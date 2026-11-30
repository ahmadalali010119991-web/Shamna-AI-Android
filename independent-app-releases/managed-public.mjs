// Public release gateway. Only approved metadata from the private service binding is exposed.
const HOST='https://midan-app-releases.midan-khabar.workers.dev';
const APPS={
 midan:{pkg:'com.midanalkhabar.app',pin:'079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c',floor:16},
 hasibat:{pkg:'com.syrianlira.calculator',pin:'ae4461cd1629197505fea7bc540c5c63bac447a40dd66fb57433962f1d8946b5',floor:39},
 shamna:{pkg:'com.shamna.qa',pin:'65f1224f1c8539870478c1ffccfb82e02adf803686eab1a17385e547239f863e',floor:8},
 dallalna:{pkg:'org.chromium.webapk.af096dfb94eddea96_v2',fixed:true,floor:1,bytes:379419,sha:'3210b204e529984aa3c58d89006b3434f8baf254b68b812b76b3e5fede0a1115'}
};
const HEX=/^[a-f0-9]{64}$/,MAX=20*1024*1024;
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const url=(app,sha)=>HOST+'/files/managed/'+app+'/'+sha+'.apk';
const json=(body,status=200)=>Response.json(body,{status,headers});
function valid(app,v,digest){
 const a=APPS[app];
 if(a?.fixed)return !!(v&&v.app===app&&v.status==='verified_fixed_release'&&v.updatesEnabled===false&&v.packageName===a.pkg&&v.versionCode===a.floor&&v.versionName==='1'&&v.sha256===a.sha&&(!digest||digest===a.sha)&&v.bytes===a.bytes&&v.fileName==='Dallalna-3.apk'&&v.apkUrl===url(app,a.sha));
 return !!(a&&v&&v.app===app&&v.status==='verified_owner_release'&&v.packageName===a.pkg&&v.certificateSha256===a.pin&&Number.isSafeInteger(v.versionCode)&&v.versionCode>=a.floor&&typeof v.versionName==='string'&&/^[A-Za-z0-9._+-]{1,64}$/.test(v.versionName)&&HEX.test(v.sha256||'')&&(!digest||digest===v.sha256)&&Number.isSafeInteger(v.bytes)&&v.bytes>=1024&&v.bytes<=MAX&&v.apkUrl===url(app,v.sha256));
}
async function metadata(env,app,digest){
 if(!Object.hasOwn(APPS,app)||!env?.RELEASE_ADMIN||!env?.RELEASE_FILES)return null;
 try{
  const path=digest?'/internal/file/'+app+'/'+digest:'/internal/current/'+app;
  const r=await env.RELEASE_ADMIN.fetch(new Request('https://release.internal'+path,{redirect:'manual'}));
  if(r.status!==200)return null;
  const v=await r.json();return valid(app,v,digest)?v:null;
 }catch{return null;}
}
export async function managedManifest(env,app){
 const v=await metadata(env,app);if(!v)return null;
 // Do not expose arbitrary private coordinator fields.
 if(APPS[app].fixed)return {versionCode:v.versionCode,versionName:v.versionName,packageName:v.packageName,sha256:v.sha256,bytes:v.bytes,apkUrl:v.apkUrl,status:v.status,updatesEnabled:false,fileName:'Dallalna-3.apk',automaticIngestionVerified:false};
 const {versionCode,versionName,packageName,certificateSha256,sha256,bytes,apkUrl,status}=v;
 return {versionCode,versionName,packageName,certificateSha256,sha256,bytes,apkUrl,status,automaticIngestionVerified:false};
}
export async function managedDownload(request,env){
 const u=new URL(request.url);
 if(!u.pathname.startsWith('/files/managed/'))return null;
 const m=/^\/files\/managed\/(midan|hasibat|shamna|dallalna)\/([a-f0-9]{64})\.apk$/.exec(u.pathname);
 if(!m||u.search||!['GET','HEAD'].includes(request.method))return json({error:'not_found'},404);
 const [,app,digest]=m,v=await metadata(env,app,digest);
 if(!v)return json({error:'not_found'},404);
 try{
  const b=await env.RELEASE_FILES.get('managed/apk/'+app+'/'+digest,'arrayBuffer');
  if(!b||b.byteLength!==v.bytes)return json({error:'release_unavailable'},503);
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
  if(actual!==digest)return json({error:'release_unavailable'},503);
  return new Response(request.method==='HEAD'?null:b,{headers:{...headers,'cache-control':'public, max-age=86400, immutable','content-type':'application/vnd.android.package-archive','content-length':String(v.bytes),'content-disposition':'attachment; filename="'+(app==='dallalna'?'Dallalna-3.apk':app+'-'+v.versionName+'.apk')+'"'}});
 }catch{return json({error:'release_unavailable'},503);}
}
