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
