// Synthetic-only self-test. No real credentials, production bindings, or external network calls.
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

// Derived-only optional cache. Never authoritative for news, publication receipts, or deduplication.
// Host must supply trusted quota observation, schema validator and lifecycle hook; no credential in source.
export function createDerivedCache({env={},fetchImpl,signalFactory=()=>AbortSignal.timeout(800),scheduleWrite}={}){
 const safeKinds=new Set(["render_metadata","media_preparation"]);
 const digest=/^[a-f0-9]{64}$/;
 const maxLength=8192;
 const utf8Length=s=>{let n=0;for(const c of s){const cp=c.codePointAt(0);n+=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4}return n};
 const raw=env.UPSTASH_REDIS_REST_URL;
 const endpoint=typeof raw==="string"&&/^https:\/\/[a-z0-9-]+\.upstash\.io\/?$/i.test(raw)?raw.replace(/\/$/,""):null;
 const readToken=env.UPSTASH_REDIS_READ_ONLY_TOKEN;
 const writeToken=env.UPSTASH_REDIS_REST_TOKEN;
 let circuitOpen=false;
 const tokenOk=t=>typeof t==="string"&&t.length>10&&!/\s/.test(t);
 async function command(args,token){
   try{
     const r=await fetchImpl(endpoint,{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},body:JSON.stringify(args),redirect:"error",signal:signalFactory()});
     if(!r.ok){circuitOpen=true;return {ok:false}}
     const text=await r.text();
     if(utf8Length(text)>maxLength*6){circuitOpen=true;return {ok:false}}
     const j=JSON.parse(text);
     if(!j||typeof j!=="object"||"error" in j||!("result" in j)){circuitOpen=true;return {ok:false}}
     return {ok:true,value:j.result};
   }catch{circuitOpen=true;return {ok:false}}
 }
 return async function getOrCompute({kind,sourceDigest,variantDigest,providerHealthy,remainingCommands,reserve=1000,validate,compute}){
   if(typeof compute!=="function")throw new TypeError("compute required");
   const allowed=safeKinds.has(kind)&&typeof sourceDigest==="string"&&digest.test(sourceDigest)&&typeof variantDigest==="string"&&digest.test(variantDigest)&&typeof validate==="function"&&providerHealthy===true&&Number.isSafeInteger(remainingCommands)&&Number.isSafeInteger(reserve)&&reserve>=0&&remainingCommands>=reserve+2&&endpoint&&tokenOk(readToken)&&typeof fetchImpl==="function"&&!circuitOpen;
   if(!allowed)return {value:await compute(),source:"origin",cache:"bypass"};
   const key=`midan:derived:v1:${kind}:${sourceDigest}:${variantDigest}`;
   const safeValidate=v=>{try{return validate(v)===true}catch{return false}};
   const get=await command(["GET",key],readToken);
   if(get.ok&&typeof get.value==="string"&&utf8Length(get.value)<=maxLength){try{const envelope=JSON.parse(get.value);if(envelope.version===1&&envelope.key===key&&safeValidate(envelope.value))return {value:envelope.value,source:"cache",cache:"hit"}}catch{}}
   const value=await compute();
   if(!get.ok||circuitOpen||!tokenOk(writeToken)||typeof scheduleWrite!=="function"||!safeValidate(value))return {value,source:"origin",cache:"miss"};
   try{
     const serialized=JSON.stringify({version:1,key,value});
     if(utf8Length(serialized)<=maxLength){
       scheduleWrite(()=>circuitOpen?Promise.resolve({ok:false}):command(["SET",key,serialized,"EX","300","NX"],writeToken));
     }
   }catch{}
   return {value,source:"origin",cache:"miss"};
 };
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
async function runCacheTests(){
 const digest="a".repeat(64),variant="b".repeat(64),env={UPSTASH_REDIS_REST_URL:"https://test-db.upstash.io",UPSTASH_REDIS_READ_ONLY_TOKEN:"mock-read-token-000",UPSTASH_REDIS_REST_TOKEN:"mock-write-token-000"};
 const params={kind:"render_metadata",sourceDigest:digest,variantDigest:variant,providerHealthy:true,remainingCommands:2000,validate:v=>!!v&&Number.isInteger(v.width),compute:async()=>({width:1024})};
 const key=`midan:derived:v1:render_metadata:${digest}:${variant}`;
 const validEnvelope=JSON.stringify({version:1,key,value:{width:720}});
 const results=[];
 async function run(name,fn){try{results.push({name,pass:!!(await fn())})}catch(e){results.push({name,pass:false,error:String(e).slice(0,100)})}}
 function setup(responses=[],override={}){
  const calls=[],writes=[];let computed=0;
  const cache=createDerivedCache({env,signalFactory:()=>undefined,fetchImpl:async(url,opt)=>{calls.push({url,command:JSON.parse(opt.body),token:opt.headers.Authorization});const r=responses.shift();if(r==="throw")throw Error("network");return {ok:r?.status===undefined||r.status===200,text:async()=>r?.raw??JSON.stringify(r?.json??{result:null})}},scheduleWrite:f=>writes.push(f),...override});
  return {calls,writes,go:(opts={})=>cache({...params,compute:async()=>{computed++;return {width:1024}},...opts}),computed:()=>computed};
 }
 await run("valid cache hit",async()=>{const s=setup([{json:{result:validEnvelope}}]);const r=await s.go();return r.source==="cache"&&r.value.width===720&&s.computed()===0&&s.calls.length===1});
 await run("cache miss and deferred TTL write",async()=>{const s=setup([{json:{result:null}},{json:{result:"OK"}}]);const r=await s.go();await s.writes[0]();return r.source==="origin"&&r.value.width===1024&&s.calls.length===2&&s.calls[1].command[3]==="EX"&&s.calls[1].command[4]==="300"&&s.calls[1].command[5]==="NX"});
 await run("429 bypass and open circuit",async()=>{const s=setup([{status:429}]);const a=await s.go(),b=await s.go();return a.value.width===1024&&b.cache==="bypass"&&s.calls.length===1&&s.writes.length===0});
 await run("network failure no cache write",async()=>{const s=setup(["throw"]);const r=await s.go();return r.source==="origin"&&s.writes.length===0});
 await run("invalid envelope not served",async()=>{const s=setup([{json:{result:"not-json"}}]);return (await s.go()).value.width===1024});
 await run("wrong key not served",async()=>{const s=setup([{json:{result:JSON.stringify({version:1,key:"other",value:{width:1}})}}]);return (await s.go()).value.width===1024});
 await run("invalid derived value not served",async()=>{const s=setup([{json:{result:JSON.stringify({version:1,key,value:{width:"bad"}})}}]);return (await s.go()).value.width===1024});
 await run("publication receipt never cached",async()=>{const s=setup();const r=await s.go({kind:"publication_receipt"});return r.cache==="bypass"&&s.calls.length===0});
 await run("archive never cached before invalidation proof",async()=>{const s=setup();return (await s.go({kind:"archive_read"})).cache==="bypass"&&s.calls.length===0});
 await run("low quota no remote calls",async()=>{const s=setup();return (await s.go({remainingCommands:1001})).cache==="bypass"&&s.calls.length===0});
 await run("unknown quota no remote calls",async()=>{const s=setup();return (await s.go({remainingCommands:undefined})).cache==="bypass"&&s.calls.length===0});
 await run("unhealthy provider no remote calls",async()=>{const s=setup();return (await s.go({providerHealthy:false})).cache==="bypass"&&s.calls.length===0});
 await run("bad digest no remote calls",async()=>{const s=setup();return (await s.go({sourceDigest:"bad"})).cache==="bypass"&&s.calls.length===0});
 await run("untrusted endpoint rejected",async()=>{const s=setup([],{env:{...env,UPSTASH_REDIS_REST_URL:"https://upstash.io.example.org"}});return (await s.go()).cache==="bypass"&&s.calls.length===0});
 await run("redirect disallowed",async()=>{let redirect;const s=setup([],{fetchImpl:async(u,o)=>{redirect=o.redirect;return {ok:false}}});await s.go();return redirect==="error"});
 await run("origin error preserved",async()=>{const s=setup([{json:{result:null}}]);try{await s.go({compute:async()=>{throw Error("origin failure")}});return false}catch(e){return e.message==="origin failure"&&s.writes.length===0}});
 await run("oversized value never written",async()=>{const s=setup([{json:{result:null}}]);await s.go({compute:async()=>({width:1,extra:"x".repeat(9000)})});return s.writes.length===0});
 await run("unknown validator bypass",async()=>{const s=setup();return (await s.go({validate:null})).cache==="bypass"&&s.calls.length===0});
 await run("API error opens circuit",async()=>{const s=setup([{json:{error:"limit"}}]);await s.go();await s.go();return s.calls.length===1&&s.writes.length===0});
 await run("read-only credential used for GET",async()=>{const s=setup([{json:{result:null}},{json:{result:"OK"}}]);await s.go();await s.writes[0]();return s.calls[0].token==="Bearer "+env.UPSTASH_REDIS_READ_ONLY_TOKEN&&s.calls[1].token==="Bearer "+env.UPSTASH_REDIS_REST_TOKEN});
 await run("unicode byte size bounded",async()=>{const s=setup([{json:{result:null}}]);await s.go({compute:async()=>({width:1,extra:"ع".repeat(4500)})});return s.writes.length===0});
 return {passed:results.filter(x=>x.pass).length,total:results.length,failed:results.filter(x=>!x.pass)};
}
export default {async fetch(request){const u=new URL(request.url);if(request.method!=="GET"||u.pathname!=="/health")return new Response(null,{status:404});const a=runTests(),b=await runCacheTests();const passed=a.passed+b.passed,total=a.total+b.total,ok=passed===67&&total===67;return new Response(JSON.stringify({status:ok?"midan-shadow-ok":"midan-shadow-fail",passed,total,policy:{passed:a.passed,total:a.total},cache:{passed:b.passed,total:b.total},mode:"synthetic-only"}),{status:ok?200:503,headers:{"content-type":"application/json","cache-control":"no-store","x-robots-tag":"noindex, nofollow"}})}};
