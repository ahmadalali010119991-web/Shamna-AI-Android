// Midan isolated shadow policy. No I/O, no publishing, no credentials. All decisions advisory.
export function validMessageId(id) {
  if(typeof id!=="string" && !(typeof id==="number"&&Number.isSafeInteger(id))) return false;
  const s=String(id);return /^[1-9]\d{0,18}$/.test(s)&&(s.length<19||s<="9223372036854775807");
}

export function assessRecovery(input) {
  const block=(reason)=>({decision:"hold",reason,send:false});
  const stop=(reason)=>({decision:"skip",reason,send:false});
  if (!input || typeof input!=="object") return block("invalid_input");
  const {job,nowMs,primaryAvailable,fence,receipt}=input;
  if (!job || !Number.isSafeInteger(nowMs) || !validMessageId(job.message_id)) return block("invalid_identity");
  if (job.state==="published"||receipt?.status==="published") return stop("already_published_or_claimed");
  if (!Number.isSafeInteger(job.source_at_ms)||job.source_at_ms>nowMs) return block("unverified_source_time");
  if (nowMs-job.source_at_ms>=4*60*60*1000) return stop("expired_source");
  if (job.synthetic===true||job.job?.synthetic===true||job.job?.test_only===true) return block("synthetic_job");
  if (["hold","manual_video","preparing","sending","submitted","unknown"].includes(job.state)) return block("unsafe_state");
  if (!["pending","failed"].includes(job.state)) return block("unsupported_state");
  if (primaryAvailable!==false) return block("primary_not_confirmed_down");
  if (job.lease_until_ms!=null&&(!Number.isSafeInteger(job.lease_until_ms)||job.lease_until_ms>=nowMs)) return block("active_or_invalid_lease");
  if (job.attempted_at_ms!=null&&(!Number.isSafeInteger(job.attempted_at_ms)||job.attempted_at_ms>nowMs)) return block("invalid_attempt_time");
  if (!fence||fence.exclusive!==true||fence.authoritative!==true||fence.primary_disabled!==true||fence.message_id!==String(job.message_id)||!Number.isSafeInteger(fence.expires_ms)||fence.expires_ms<=nowMs||!Number.isSafeInteger(fence.epoch)||fence.epoch<1) return block("no_exclusive_fence");
  if (!receipt||receipt.status!=="not_published"||receipt.authoritative!==true||receipt.message_id!==String(job.message_id)||receipt.all_attempts_reconciled!==true||!Number.isSafeInteger(receipt.checked_at_ms)||receipt.checked_at_ms>nowMs||nowMs-receipt.checked_at_ms>60000||receipt.checked_at_ms<(job.attempted_at_ms??0)) return block("unconfirmed_receipt");
  return {decision:"candidate",reason:"exclusive_fence_and_verified_nonpublication",send:false,epoch:fence.epoch};
}

export function assessShadowUpdate(previous,incoming){
  const hold=reason=>({apply:false,reason});
  if(!incoming||!["pending","preparing","sending","submitted","published","manual_video","hold","failed","unknown"].includes(incoming.state)||!Number.isSafeInteger(incoming.version)||incoming.version<1||!/^[a-f0-9]{64}$/.test(incoming.content_hash??"")||!validMessageId(incoming.message_id)||typeof incoming.message_id!=="string")return hold("invalid_snapshot");
  if(incoming.state==="published"&&(typeof incoming.receipt_id!=="string"||!incoming.receipt_id.trim()))return hold("missing_publication_receipt");
  if(!previous)return {apply:true,reason:"first_snapshot"};
  if(previous.message_id!==incoming.message_id)return hold("identity_mismatch");
  if(previous.state==="published"&&incoming.state!=="published")return hold("published_state_immutable");
  if(previous.state==="published"&&previous.receipt_id!==incoming.receipt_id)return hold("receipt_conflict");
  if(!Number.isSafeInteger(previous.version)||incoming.version<previous.version)return hold("stale_snapshot");
  if(incoming.version===previous.version)return hold(incoming.content_hash===previous.content_hash&&incoming.state===previous.state&&incoming.receipt_id===previous.receipt_id?"duplicate_snapshot":"version_conflict");
  return {apply:true,reason:"newer_snapshot"};
}

export function selectCachePolicy({kind,providerHealthy,remainingCommands,minimumReserve=1000}={}){
  if(!["render_metadata","archive_read","media_preparation"].includes(kind))return {useCache:false,reason:"not_authoritative_storage"};
  if(providerHealthy!==true||!Number.isSafeInteger(remainingCommands)||!Number.isSafeInteger(minimumReserve)||minimumReserve<0||remainingCommands<=minimumReserve)return {useCache:false,reason:"quota_or_health_guard"};
  return {useCache:true,ttlSeconds:kind==="archive_read"?30:300};
}
