// Standalone synthetic self-test; no production bindings, secrets, news, or external I/O.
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

function runTests(){
const now=1800000000000;
const base={nowMs:now,primaryAvailable:false,job:{message_id:"123",state:"failed",source_at_ms:now-60000,lease_until_ms:now-1000,attempted_at_ms:now-5000},fence:{exclusive:true,authoritative:true,primary_disabled:true,message_id:"123",expires_ms:now+60000,epoch:1},receipt:{status:"not_published",authoritative:true,message_id:"123",all_attempts_reconciled:true,checked_at_ms:now-1000}};
const copy=()=>JSON.parse(JSON.stringify(base));
const cases=[
["valid candidate",x=>{}, "candidate"],
["published",x=>x.job.state="published","skip"],
["confirmed receipt",x=>x.receipt.status="published","skip"],
["old news",x=>x.job.source_at_ms=now-14400000,"skip"],
["missing source time",x=>delete x.job.source_at_ms,"hold"],
["future source time",x=>x.job.source_at_ms=now+1,"hold"],
["synthetic",x=>x.job.synthetic=true,"hold"],
["hold",x=>x.job.state="hold","hold"],
["manual video",x=>x.job.state="manual_video","hold"],
["sending",x=>x.job.state="sending","hold"],
["submitted",x=>x.job.state="submitted","hold"],
["unknown",x=>x.job.state="unknown","hold"],
["preparing",x=>x.job.state="preparing","hold"],
["primary alive",x=>x.primaryAvailable=true,"hold"],
["primary ambiguous",x=>delete x.primaryAvailable,"hold"],
["active lease",x=>x.job.lease_until_ms=now+1,"hold"],
["no fence",x=>delete x.fence,"hold"],
["no exclusive fence",x=>x.fence.exclusive=false,"hold"],
["primary not fenced",x=>x.fence.primary_disabled=false,"hold"],
["expired fence",x=>x.fence.expires_ms=now,"hold"],
["wrong fence identity",x=>x.fence.message_id="456","hold"],
["no receipt",x=>delete x.receipt,"hold"],
["ambiguous receipt",x=>x.receipt.status="unknown","hold"],
["receipt stale",x=>x.receipt.checked_at_ms=now-60001,"hold"],
["receipt before attempt",x=>x.receipt.checked_at_ms=now-6000,"hold"],
["receipt wrong identity",x=>x.receipt.message_id="456","hold"],
["partial reconciliation",x=>x.receipt.all_attempts_reconciled=false,"hold"],
["unsafe numeric id",x=>x.job.message_id=9007199254740992,"hold"],
["out of bigint range",x=>x.job.message_id="9223372036854775808","hold"],
["array ID",x=>x.job.message_id=["123"],"hold"]
];
const shadow={message_id:"123",state:"pending",version:2,content_hash:"a".repeat(64)};
const sc=[
["initial",null,shadow,true],
["duplicate",shadow,{...shadow},false],
["stale",shadow,{...shadow,version:1},false],
["version conflict",shadow,{...shadow,content_hash:"b".repeat(64)},false],
["new version",shadow,{...shadow,version:3,state:"published",receipt_id:"r1"},true],
["published regression",{...shadow,state:"published",receipt_id:"r1"},{...shadow,version:3,state:"pending"},false],
["receipt conflict",{...shadow,state:"published",receipt_id:"r1"},{...shadow,version:3,state:"published",receipt_id:"r2"},false],
["wrong ID",shadow,{...shadow,version:3,message_id:"456"},false],
["bad digest",shadow,{...shadow,version:3,content_hash:"x"},false],
["missing published receipt",shadow,{...shadow,version:3,state:"published"},false],
["oversized snapshot ID",null,{...shadow,message_id:"9223372036854775808"},false]
];
const cc=[["healthy cache",{kind:"archive_read",providerHealthy:true,remainingCommands:5000},true],["quota",{kind:"archive_read",providerHealthy:true,remainingCommands:1000},false],["down",{kind:"render_metadata",providerHealthy:false,remainingCommands:5000},false],["receipt cannot cache",{kind:"publication_receipt",providerHealthy:true,remainingCommands:5000},false],["invalid reserve",{kind:"archive_read",providerHealthy:true,remainingCommands:5000,minimumReserve:NaN},false]];
const results=[...cases.map(([name,mut,want])=>{const x=copy();mut(x);const got=assessRecovery(x);return {name,pass:got.decision===want&&got.send===false}}),...sc.map(([name,p,i,want])=>({name,pass:assessShadowUpdate(p,i).apply===want})),...cc.map(([name,i,want])=>({name,pass:selectCachePolicy(i).useCache===want}))];
return {passed:results.filter(x=>x.pass).length,total:results.length,failed:results.filter(x=>!x.pass)};
}

export default { async fetch(request){ const url=new URL(request.url); if(request.method!=="GET"||url.pathname!=="/health")return new Response(null,{status:404}); const s=runTests(); const ok=s.failed.length===0&&s.total===46; return new Response(JSON.stringify({status:ok?"midan-shadow-ok":"midan-shadow-fail",passed:s.passed,total:s.total,mode:"synthetic-only"}),{status:ok?200:503,headers:{"content-type":"application/json","cache-control":"no-store","x-robots-tag":"noindex, nofollow"}}); }};
