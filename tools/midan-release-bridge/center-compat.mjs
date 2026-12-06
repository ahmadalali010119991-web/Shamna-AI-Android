const ORIGIN='https://release-center-production.up.railway.app';
const PKG='com.midanalkhabar.app';
const BASELINE_CODE=16;
const CERT='079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c';
export function compatibleMidanRelease(data, current) {
 if(!data||typeof data!=='object'||data.available!==true||data.app!=='midan'||data.package!==PKG
   ||data.url!==ORIGIN+'/download/midan'||!Number.isSafeInteger(data.versionCode)
   ||data.versionCode<=Math.max(BASELINE_CODE,current?.versionCode??0)||data.versionCode>1000000
   ||typeof data.version!=='string'||!/^[0-9A-Za-z._-]{1,24}$/.test(data.version)
   ||typeof data.sha256!=='string'||!/^[a-f0-9]{64}$/.test(data.sha256)||data.sha256===current?.sha256
   ||!Number.isSafeInteger(data.size)||data.size<1024||data.size>20*1024*1024) return null;
 return {versionCode:data.versionCode,versionName:data.version,packageName:PKG,apkUrl:data.url,sha256:data.sha256,certificateSha256:CERT,bytes:data.size,status:'owner_release_center',automaticIngestionVerified:false};
}
export async function centerOrPinned(current, transport=fetch) {
 try{
  const w=await transport(ORIGIN+'/api/releases/midan',{method:'GET',redirect:'error',headers:{accept:'application/json','cache-control':'no-cache'},signal:AbortSignal.timeout(3000)});
  if(w.status!==200||!w.headers.get('content-type')?.toLowerCase().includes('application/json')||Number(w.headers.get('content-length'))>8192||!w.body){await w.body?.cancel();return current;}
  const rdr=w.body.getReader(), dec=new TextDecoder('utf-8',{fatal:true});
  let total=0,s='';
  try{
   for(;;){const r=await rdr.read();if(r.done)break;if((total+=r.value.length)>8192){await rdr.cancel();return current;}s+=dec.decode(r.value,{stream:true});}
   s+=dec.decode();
  }finally{rdr.releaseLock();}
  return compatibleMidanRelease(JSON.parse(s),current)??current;
 }catch{return current;}
}
