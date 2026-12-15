// Isolated synthetic cache regression test; no credentials or real network access.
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

export default {async fetch(request){const u=new URL(request.url);if(request.method!=="GET"||u.pathname!=="/health")return new Response(null,{status:404});const s=await runCacheTests(),ok=s.passed===21&&s.total===21;return new Response(JSON.stringify({status:ok?"midan-cache-ok":"midan-cache-fail",passed:s.passed,total:s.total,failed:s.failed.map(x=>x.name),mode:"synthetic-only"}),{status:ok?200:503,headers:{"content-type":"application/json","cache-control":"no-store","x-robots-tag":"noindex,nofollow"}})}};
