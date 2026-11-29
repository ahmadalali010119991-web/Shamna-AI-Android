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
      "verification": "existing-release-metadata"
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
      "apk": "Dallalna-2.apk",
      "url": "https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Dallalna-2.apk",
      "bytes": 379419,
      "provider": "supabase",
      "verification": "existing-storage-metadata"
    }
  }
};

const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
function json(data,status=200){return Response.json(data,{status,headers});}
export default {async fetch(request){
 const u=new URL(request.url);
 if(!['GET','HEAD'].includes(request.method))return json({error:'method_not_allowed'},405);
 if(u.pathname==='/health'&&!u.search)return json({ok:true,schemaVersion:1,applications:Object.keys(catalog.apps).length,automaticUpdateVerified:false});
 if(u.pathname==='/api/apps'&&!u.search)return json(catalog);
 const match=/^\/download\/(midan|hasibat|shamna|dallalna)$/.exec(u.pathname);
 const id=match&&!u.search?match[1]:u.pathname==='/api/download'&&u.searchParams.size===1?u.searchParams.get('app'):null;
 if(!id||!Object.hasOwn(catalog.apps,id))return json({error:'not_found'},404);
 return new Response(null,{status:302,headers:{...headers,location:catalog.apps[id].url}});
}};
