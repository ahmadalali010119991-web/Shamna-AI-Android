// Synthetic checkpoint validation and held recovery. Never publishes.
export async function verifyCheckpoint(checkpoint,digest,nowMs,maxAgeMs=300000) {
 const fail=reason=>({ok:false,reason});
 if(!checkpoint||typeof digest!=="function"||!Number.isSafeInteger(nowMs)||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0)return fail("invalid_input");
 const {manifest_text,manifest_hash,item_count,created_ms,checkpoint_seq}=checkpoint;
 if(typeof manifest_text!=="string"||manifest_text.length>2000000||!/^[a-f0-9]{64}$/.test(manifest_hash??"")||!Number.isSafeInteger(item_count)||item_count<1||item_count>1000||!Number.isSafeInteger(checkpoint_seq)||checkpoint_seq<1)return fail("invalid_checkpoint");
 if(!Number.isSafeInteger(created_ms)||created_ms>nowMs||nowMs-created_ms>maxAgeMs)return fail("stale_checkpoint");
 try{
  if(await digest(manifest_text)!==manifest_hash)return fail("manifest_integrity");
  const rows=JSON.parse(manifest_text);
  if(!Array.isArray(rows)||rows.length!==item_count)return fail("count_mismatch");
  const keys=new Set();
  for(const row of rows){
   if(!row||typeof row.event_id!=="string"||!row.event_id||row.event_id.length>128||!["prisma","turso"].includes(row.destination)||typeof row.message_id!=="string"||!/^[1-9]\d{0,18}$/.test(row.message_id)||BigInt(row.message_id)>9223372036854775807n||typeof row.source_version!=="string"||!/^[1-9]\d{0,18}$/.test(row.source_version)||BigInt(row.source_version)>9223372036854775807n||!["pending","leased","acked","conflict"].includes(row.state)||typeof row.payload_text!=="string"||!/^[a-f0-9]{64}$/.test(row.content_hash??""))return fail("invalid_row");
   const key=JSON.stringify([row.event_id,row.destination]);if(keys.has(key))return fail("duplicate_row");keys.add(key);
   const payload=JSON.parse(row.payload_text);
   if(payload?.synthetic!==true||payload?.neverPublish!==true)return fail("unsafe_payload");
   if(await digest(row.payload_text)!==row.content_hash)return fail("row_integrity");
  }
  return {ok:true,reason:"verified",rows};
 }catch{return fail("invalid_manifest")}
}
export async function recoverHeld({authority,backup,restore,digest,nowMs,maxAgeMs,primaryDown,owner,minimumSeq=1}={}){
 const hold=reason=>({status:"hold",reason,send:false});
 if(primaryDown!==true)return hold("primary_not_confirmed_down");
 if(owner!=="backup-probe"||!Number.isSafeInteger(minimumSeq)||minimumSeq<1)return hold("invalid_recovery_context");
 try {
  const lease=await authority.acquire(owner);
  if(!lease||lease.owner!==owner||!Number.isSafeInteger(lease.epoch)||lease.epoch<1)return hold("no_authoritative_lease");
  const checkpoint=await backup.latest();
  if(!checkpoint||checkpoint.checkpoint_seq<minimumSeq)return hold("checkpoint_rollback");
  const result=await verifyCheckpoint(checkpoint,digest,nowMs,maxAgeMs);
  if(!result.ok)return hold(result.reason);
  if(await authority.valid(owner,lease.epoch)!==true)return hold("lease_lost");
  // restoreHeld must atomically validate this exact epoch in its authoritative DB transaction.
  // The result is a held copy only; the engine never receives a publishing adapter.
  const stored=await restore.held(checkpoint,lease.epoch,owner);
  if(stored?.epoch!==lease.epoch||stored?.checkpoint_seq!==checkpoint.checkpoint_seq||stored?.verified!==true||stored?.held_count!==result.rows.length||stored?.sendable_count!==0)return hold("restore_unverified");
  if(await authority.valid(owner,lease.epoch)!==true)return hold("lease_lost_after_restore");
  return {status:"restored_held",checkpoint_seq:checkpoint.checkpoint_seq,rows:result.rows.length,epoch:lease.epoch,send:false};
 }catch{return hold("dependency_unavailable")}
}
