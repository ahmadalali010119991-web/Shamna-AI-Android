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

const originalPolicyWorker = { async fetch(request){ const url=new URL(request.url); if(request.method!=="GET"||url.pathname!=="/health")return new Response(null,{status:404}); const s=runTests(); const ok=s.failed.length===0&&s.total===46; return new Response(JSON.stringify({status:ok?"midan-shadow-ok":"midan-shadow-fail",passed:s.passed,total:s.total,mode:"synthetic-only"}),{status:ok?200:503,headers:{"content-type":"application/json","cache-control":"no-store","x-robots-tag":"noindex, nofollow"}}); }};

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

// Synthetic-only replication. No publishing or secret handling. Dependency-injected durable adapters.
export async function replicateOne({journal, destinations, digest, destination, eventId, leaseToken}) {
  if(!["prisma","turso"].includes(destination)||typeof eventId!=="string"||!eventId||eventId.length>128||typeof leaseToken!=="string"||!leaseToken||typeof digest!=="function")return {status:"invalid_input"};
  const dest=destinations?.[destination];
  if(!dest||typeof dest.putIfAbsent!=="function"||typeof dest.read!=="function")return {status:"not_configured"};
  let row;
  try {row=await journal.claim(destination,eventId,leaseToken)} catch{return {status:"claim_failed"}}
  if(!row)return {status:"not_claimed"};
  const same=row.event_id===eventId&&row.destination===destination&&row.lease_token===leaseToken;
  if(!same||typeof row.payload_text!=="string"||!/^[a-f0-9]{64}$/.test(row.content_hash??""))return {status:"invalid_claim"};
  try {
    const doc=JSON.parse(row.payload_text);
    if(doc?.synthetic!==true||doc?.neverPublish!==true)return {status:"unsafe_payload"};
    if(await digest(row.payload_text)!==row.content_hash)return {status:"source_integrity_failure"};
  } catch{return {status:"source_integrity_failure"}}
  try {
    await dest.putIfAbsent(eventId,row.payload_text);
    const read=await dest.read(eventId);
    if(typeof read!=="string")return {status:"readback_unavailable"};
    if(read!==row.payload_text||await digest(read)!==row.content_hash) {
      return {status:await journal.conflict(destination,eventId,leaseToken,row.content_hash)===true?"conflict":"lease_lost"};
    }
    return {status:await journal.ack(destination,eventId,leaseToken,row.content_hash)===true?"acked":"lease_lost"};
  } catch {return {status:"retry_after_lease"}}
}

async function runRecoveryTests(){
 const payload=JSON.stringify({synthetic:true,neverPublish:true,text:"probe"}),hash="a".repeat(64),mh="b".repeat(64);
 const row={event_id:"probe-1",destination:"prisma",message_id:"1",source_version:"1",state:"acked",payload_text:payload,content_hash:hash};
 const checkpoint={checkpoint_seq:2,created_ms:900,item_count:1,manifest_text:JSON.stringify([row]),manifest_hash:mh};
 const digest=async s=>s===payload?hash:mh;
 const checks=[];
 async function run(name,opts,want,reason){
 let calls=0;
 const r=await recoverHeld({authority:{acquire:async()=>({owner:"backup-probe",epoch:2}),valid:async()=>true,...opts?.authority},backup:{latest:async()=>({...checkpoint,...opts?.cp}),...opts?.backup},restore:{held:async()=>{calls++;return {epoch:2,checkpoint_seq:2,held_count:1,sendable_count:0,verified:true,...opts?.stored}}},digest,nowMs:1000,maxAgeMs:200,primaryDown:true,owner:"backup-probe",...opts?.input});
 checks.push({name,pass:r.status===want&&r.send===false&&(!reason||r.reason===reason)&&(!opts?.noRestore||calls===0),status:r.status,reason:r.reason});
 }
 await run("verified independent restore",{},"restored_held");
 await run("primary available",{input:{primaryDown:false},noRestore:true},"hold","primary_not_confirmed_down");
 await run("unknown primary status",{input:{primaryDown:undefined},noRestore:true},"hold","primary_not_confirmed_down");
 await run("authority unavailable",{authority:{acquire:async()=>{throw Error()}},noRestore:true},"hold","dependency_unavailable");
 await run("concurrent recovery blocked",{authority:{acquire:async()=>null},noRestore:true},"hold","no_authoritative_lease");
 await run("stale checkpoint",{cp:{created_ms:700},noRestore:true},"hold","stale_checkpoint");
 await run("future timestamp",{cp:{created_ms:1001},noRestore:true},"hold","stale_checkpoint");
 await run("older checkpoint refused",{input:{minimumSeq:3},noRestore:true},"hold","checkpoint_rollback");
 await run("manifest checksum mismatch",{cp:{manifest_hash:"c".repeat(64)},noRestore:true},"hold","manifest_integrity");
 await run("partial manifest",{cp:{item_count:2},noRestore:true},"hold","count_mismatch");
 await run("duplicate rows",{cp:{manifest_text:JSON.stringify([row,row]),item_count:2},noRestore:true},"hold","duplicate_row");
 await run("unsafe payload",{cp:{manifest_text:JSON.stringify([{...row,payload_text:'{"synthetic":false}'}])},noRestore:true},"hold","unsafe_payload");
 await run("row checksum mismatch",{cp:{manifest_text:JSON.stringify([{...row,content_hash:"c".repeat(64)}])},noRestore:true},"hold","row_integrity");
 await run("lease lost before restore",{authority:{valid:async()=>false},noRestore:true},"hold","lease_lost");
 await run("restore verification missing",{stored:{verified:false}},"hold","restore_unverified");
 await run("partial restored rows",{stored:{held_count:0}},"hold","restore_unverified");
 await run("sendable rows forbidden",{stored:{sendable_count:1}},"hold","restore_unverified");
 await run("wrong epoch",{stored:{epoch:1}},"hold","restore_unverified");
 let valid=0;await run("lease lost after held restore",{authority:{valid:async()=>++valid===1}},"hold","lease_lost_after_restore");
 return {passed:checks.filter(x=>x.pass).length,total:checks.length,failed:checks.filter(x=>!x.pass)};
}
async function runReplicationTests(){
 const payload=JSON.stringify({synthetic:true,neverPublish:true,text:"test"}),h="a".repeat(64),base={event_id:"probe",destination:"prisma",lease_token:"lease-1",payload_text:payload,content_hash:h};
 const checks=[];
 async function run(name,opts,want,ackWant=0,conflictWant=0){
  let a=0,c=0,w=0;const journal={claim:async()=>({...base,...opts?.row}),ack:async()=>{a++;return opts?.ack!==false},conflict:async()=>{c++;return opts?.conflict!==false},...opts?.journal};
  const dest={putIfAbsent:async()=>{w++;if(opts?.writeError)throw Error("write")},read:async()=>{if(opts?.readError)throw Error("read");return opts&&"read" in opts?opts.read:payload}};
  const r=await replicateOne({journal,destinations:{prisma:dest},digest:async s=>s===payload?h:"b".repeat(64),destination:"prisma",eventId:"probe",leaseToken:"lease-1",...opts?.input});checks.push({name,pass:r.status===want&&a===ackWant&&c===conflictWant,status:r.status});
 }
 await run("verified write and read",{ },"acked",1);
 await run("no available lease",{journal:{claim:async()=>null}},"not_claimed");
 await run("claim unavailable",{journal:{claim:async()=>{throw Error()}}},"claim_failed");
 await run("wrong lease",{row:{lease_token:"old"}},"invalid_claim");
 await run("wrong destination",{row:{destination:"turso"}},"invalid_claim");
 await run("wrong event",{row:{event_id:"other"}},"invalid_claim");
 await run("hash mismatch",{row:{content_hash:"b".repeat(64)}},"source_integrity_failure");
 await run("non synthetic",{row:{payload_text:'{"synthetic":false}'}},"unsafe_payload");
 await run("write failed",{writeError:true},"retry_after_lease");
 await run("read failed",{readError:true},"retry_after_lease");
 await run("missing read",{read:null},"readback_unavailable");
 await run("different bytes",{read:"different"},"conflict",0,1);
 await run("conflict with expired lease",{read:"different",conflict:false},"lease_lost",0,1);
 await run("ack with expired lease",{ack:false},"lease_lost",1);
 await run("unknown destination",{input:{destination:"other"}},"invalid_input");
 return {passed:checks.filter(x=>x.pass).length,total:checks.length,failed:checks.filter(x=>!x.pass)};
}
export default {async fetch(request){const u=new URL(request.url);if(request.method==="GET"&&u.pathname==="/backup-health"){const a=await runRecoveryTests(),b=await runReplicationTests(),passed=a.passed+b.passed,total=a.total+b.total,ok=passed===34&&total===34;return Response.json({status:ok?"midan-backup-ok":"midan-backup-fail",passed,total,recovery:a.passed,replication:b.passed,mode:"synthetic-only"},{status:ok?200:503,headers:{"cache-control":"no-store","x-robots-tag":"noindex,nofollow"}})}return originalPolicyWorker.fetch(request)}};
