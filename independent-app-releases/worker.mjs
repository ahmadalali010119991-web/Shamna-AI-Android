import {ciAuthorized} from './ci-identity.mjs';
import {managedManifest,managedDownload} from './managed-public.mjs';
const landing="<!doctype html><html lang=\"ar\" dir=\"rtl\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>ميدان الخبر — تحميل التطبيق</title><style>:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#06142b;color:#f4f7fc}*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 25%,#0a2d60,#06142b 65%)}main{width:min(100%,420px);text-align:center;padding:36px 24px;border:1px solid #30476c;border-radius:26px;background:#0b1c35}img{width:88px;height:88px;border-radius:22px}h1{color:#f0bc55;margin:22px 0 8px}p{color:#c4d3e5;line-height:1.75;margin:0 0 28px}a{display:block;text-decoration:none;padding:15px 10px;border-radius:12px;color:#f4f7fc;font-weight:650;background:#0a2d60;border:1px solid #354d73}.download{background:#f0bc55;color:#06142b;font-size:18px;border:0;margin-bottom:14px}.social{display:grid;grid-template-columns:1fr 1fr;gap:12px}a:focus-visible{outline:2px solid #00bdf5;outline-offset:3px}</style><main><img src=\"/logo.webp\" alt=\"شعار ميدان الخبر\"><h1>ميدان الخبر</h1><p>تابع الأخبار عبر التطبيق الرسمي.</p><a class=\"download\" href=\"/download/midan\">تحميل التطبيق مباشرة</a><div class=\"social\"><a href=\"https://t.me/maydan_alkhabar\">تيليجرام</a><a href=\"https://www.facebook.com/maydan.alkhabar\">فيسبوك</a></div></main></html>";
const logo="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";
const catalog={
  "schemaVersion": 1,
  "policy": "existing-approved-downloads-only",
  "automaticUpdateVerified": false,
  "apps": {
    "midan": {
      "name": "ميدان الخبر",
      "apk": "Midan-AlKhabar-v1.3.10.apk",
      "url": "https://github.com/ahmadalali010119991-web/Shamna-AI-Android/releases/download/midan-v1.3.10/Midan-AlKhabar-v1.3.10.apk",
      "bytes": 3133529,
      "releaseTag": "midan-v1.3.10",
      "sha256": "cc1690c671fc9039bec5b8391c24540e70cbe02b03c43a218796003ff26c10f9",
      "provider": "github",
      "verification": "download-and-android-signature-verified"
    },
    "hasibat": {
      "name": "حاسبة الليرة",
      "apk": "Hasibat-AlLira-v1.8.26.apk",
      "url": "https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Hasibat-AlLira-v1.8.26.apk",
      "bytes": 11980513,
      "provider": "supabase",
      "verification": "existing-storage-metadata"
    },
    "shamna": {
      "name": "Shamna AI",
      "apk": "Shamna-AI-v1.7-Hourly-79-Facts.apk",
      "url": "https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Shamna-AI-v1.7-Hourly-79-Facts.apk",
      "bytes": 378517,
      "provider": "supabase",
      "verification": "existing-storage-metadata"
    },
    "dallalna": {
      "name": "دلّالنا",
      "apk": "Dallalna-3.apk",
      "updatesEnabled": false,
      "sha256": "3210b204e529984aa3c58d89006b3434f8baf254b68b812b76b3e5fede0a1115",
      "url": "https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Dallalna-2.apk",
      "bytes": 379419,
      "provider": "supabase",
      "verification": "existing-storage-metadata"
    }
  }
};

const verifiedRelease={
  "versionCode": 14,
  "versionName": "1.3.10",
  "packageName": "com.midanalkhabar.app",
  "apkUrl": "https://github.com/ahmadalali010119991-web/Shamna-AI-Android/releases/download/midan-v1.3.10/Midan-AlKhabar-v1.3.10.apk",
  "sha256": "cc1690c671fc9039bec5b8391c24540e70cbe02b03c43a218796003ff26c10f9",
  "certificateSha256": "079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c",
  "bytes": 3133529,
  "status": "verified_public_baseline",
  "automaticIngestionVerified": false
};
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
function json(data,status=200){return Response.json(data,{status,headers});}
export default {async fetch(request,env){
 const u=new URL(request.url);
 if(!['GET','HEAD'].includes(request.method))return json({error:'method_not_allowed'},405);
 if(u.pathname==='/'&&!u.search)return new Response(request.method==='HEAD'?null:landing,{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
 if(u.pathname==='/logo.webp'&&!u.search)return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(logo),c=>c.charCodeAt(0)),{headers:{...headers,'content-type':'image/webp'}});
 if(u.pathname==='/internal/ci-auth'&&!u.search&&request.method==='GET')return await ciAuthorized(request)?json({authorized:true,scope:'release-audit-only'}):json({error:'not_found'},404);
 const candidate=/^\/internal\/ci\/candidate\/([1-9][0-9]{0,7})$/.exec(u.pathname);
 const listing=u.pathname==='/internal/ci/candidates';
 if((candidate||listing)&&!u.search&&request.method==='GET'){
  if(!await ciAuthorized(request))return json({error:'not_found'},404);
  if(!env?.PUBLISHER)return json({error:'candidate_service_unavailable'},503);
  try{
   const target=listing?'https://publisher.internal/internal/app-release-candidates':'https://publisher.internal/internal/app-release-candidate/'+candidate[1];
   const r=await env.PUBLISHER.fetch(new Request(target,{method:'GET',redirect:'manual'}));
   if(listing&&r.status===200){
    const j=await r.json();if(!Array.isArray(j?.candidates)||j.candidates.length>10||j.candidates.some(x=>!Number.isSafeInteger(x?.mid)||x.mid<1||x.mid>99999999||!Number.isSafeInteger(x?.bytes)||x.bytes<1024||x.bytes>20971520))return json({error:'candidate_service_unavailable'},503);
    return json({candidates:j.candidates.map(x=>({mid:x.mid,bytes:x.bytes}))});
   }
   if(!listing&&r.status===200){
    const size=r.headers.get('content-length'),hash=r.headers.get('x-release-sha256');
    if(!r.body||!/^[0-9]{4,8}$/.test(size||'')||Number(size)<1024||Number(size)>20971520||!/^[a-f0-9]{64}$/.test(hash||'')||r.headers.get('x-release-verification')!=='bytes-only'){await r.body?.cancel();return json({error:'candidate_service_unavailable'},503)}
    return new Response(r.body,{headers:{...headers,'content-type':'application/octet-stream','content-length':size,'x-release-sha256':hash,'x-release-verification':'bytes-only'}});
   }
   await r.body?.cancel();
   return json({error:r.status===404?'candidate_not_found':'candidate_service_unavailable'},r.status===404?404:503);
  }catch{return json({error:'candidate_service_unavailable'},503)}
 }
 const managed=await managedDownload(request,env);if(managed)return managed;
 if(u.pathname==='/health'&&!u.search)return json({ok:true,schemaVersion:1,applications:Object.keys(catalog.apps).length,automaticUpdateVerified:false});
 if(u.pathname==='/api/apps'&&!u.search){
  // Keep the existing catalog schema and legacy fallback, but never advertise stale
  // URLs or stale file metadata when a newer verified owner release is available.
  const apps=Object.fromEntries(await Promise.all(Object.entries(catalog.apps).map(async ([id,legacy])=>{
   const current=await managedManifest(env,id);
   if(!current)return [id,legacy];
   if(id==='dallalna')return [id,{name:legacy.name,apk:current.fileName,url:current.apkUrl,bytes:current.bytes,sha256:current.sha256,provider:'managed',verification:'verified-fixed-release',updatesEnabled:false,versionCode:current.versionCode,versionName:current.versionName,packageName:current.packageName}];
   return [id,{name:legacy.name,apk:id+'-'+current.versionName+'.apk',url:current.apkUrl,bytes:current.bytes,sha256:current.sha256,provider:'managed',verification:'download-and-android-signature-verified',versionCode:current.versionCode,versionName:current.versionName,packageName:current.packageName,certificateSha256:current.certificateSha256}];
  })));
  return json({...catalog,apps});
 }
 if(u.pathname==='/api/release'){
  if(u.searchParams.size!==1||u.searchParams.getAll('app').length!==1)return json({error:'invalid_app'},400);
  const app=u.searchParams.get('app');
  if(app==='dallalna')return json({error:'updates_disabled',updatesEnabled:false},410);
  const current=await managedManifest(env,app==='midan-alkhabar'?'midan':app);if(current)return json(current);
  if(app==='midan'||app==='midan-alkhabar')return json(verifiedRelease);
  if(['hasibat','shamna','dallalna'].includes(app))return json({error:'no_verified_public_baseline'},503);
  return json({error:'invalid_app'},400);
 }
 const match=/^\/download\/(midan|hasibat|shamna|dallalna)$/.exec(u.pathname);
 const id=match&&!u.search?match[1]:u.pathname==='/api/download'&&u.searchParams.size===1?u.searchParams.get('app'):null;
 if(!id||!Object.hasOwn(catalog.apps,id))return json({error:'not_found'},404);
 const current=await managedManifest(env,id);
 return new Response(null,{status:302,headers:{...headers,location:current?.apkUrl||catalog.apps[id].url}});
}};
