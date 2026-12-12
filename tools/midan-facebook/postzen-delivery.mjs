// PostZen direct server adapter; only uses a scoped server secret.
// Based on the confirmed media upload and Facebook receipts from the production pilot.
const BASE='https://api.postzen.dev/v1';
export const POSTZEN_ACCOUNT='j97f90w2yvmg8vjf83rhr4t8x58kz6ky';
const PROFILE='m57cn6dg5cwbypp6rsp8a77qr18kyqg0';
const UPLOAD_HOST='postzen-media.ee203b2a7d321a85194930c88a2517da.r2.cloudflarestorage.com';
export class PostZenError extends Error{constructor(kind){super(kind);this.kind=kind}}
function url(value,host){let u;try{u=new URL(value)}catch{throw new PostZenError('invalid_url')}if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname!==host||u.hash)throw new PostZenError('invalid_url');return u.href}
const validId=id=>typeof id==='string'&&/^[a-z0-9]{20,60}$/.test(id);
async function request(env,path,init,fetcher,submission=false){
 if(!env.POSTZEN_API_KEY)throw new PostZenError('unconfigured');
 let r;try{r=await fetcher(BASE+path,{...init,headers:{Authorization:'Bearer '+env.POSTZEN_API_KEY,'Content-Type':'application/json',...init.headers},redirect:'manual',signal:AbortSignal.timeout(25000)})}catch{throw new PostZenError(submission?'unknown':'temporary')}
 if(r.status===429)throw new PostZenError('rate_limited');
 if(r.status===402)throw new PostZenError('provider_quota');
 if([401,403].includes(r.status))throw new PostZenError('unconfigured');
 if(!r.ok)throw new PostZenError(submission?'unknown':'temporary');
 try{return await r.json()}catch{throw new PostZenError(submission?'unknown':'temporary')}
}
export async function uploadPostZen(image,env,fetcher=fetch){
 const blob=image?.blob,type=blob?.type;
 if(!['image/png','image/jpeg'].includes(type)||!blob.size||blob.size>10485760)throw new PostZenError('image_unavailable');
 const p=await request(env,'/media/presign',{method:'POST',body:JSON.stringify({filename:type==='image/png'?'midan.png':'midan.jpg',contentType:type,size:blob.size,profileId:PROFILE})},fetcher);
 const put=url(p.uploadUrl,UPLOAD_HOST),pub=url(p.publicUrl,'media.postzen.dev');
 let r;try{r=await fetcher(put,{method:'PUT',headers:{'Content-Type':type},body:blob,redirect:'manual',signal:AbortSignal.timeout(25000)})}catch{throw new PostZenError('temporary')}
 if(!r.ok)throw new PostZenError('image_unavailable');
 return pub;
}
export function postZenReceipt(data,expectedId=null){
 const p=data?.post||data?.existingPost;
 if(!validId(p?._id)||(expectedId&&p._id!==expectedId)||!Array.isArray(p.platforms)||p.platforms.length!==1)throw new PostZenError('unknown');
 const t=p.platforms[0],acct=typeof t.accountId==='object'?t.accountId?._id:t.accountId;
 if(t.platform!=='facebook'||acct!==POSTZEN_ACCOUNT)throw new PostZenError('unknown');
 let externalUrl=null;
 if(t.platformPostUrl){
   const u=url(t.platformPostUrl,'www.facebook.com');
   if(!/^https:\/\/www\.facebook\.com\/1343527822187968_\d+$/.test(u))throw new PostZenError('unknown');
   externalUrl=u;
 }
 const state=p.status==='published'&&t.status==='published'&&externalUrl?'published':p.status==='failed'&&t.status==='failed'&&!t.platformPostId&&!externalUrl?'failed':'submitted';
 return {id:p._id,state,externalUrl};
}
export async function submitPostZen(job,ids,env,attempt,fetcher=fetch){
 if(job?.confirmed!==true||!job.text?.trim()||!Array.isArray(ids)||ids.length<1||ids.length>10||!/^[a-f0-9-]{36}$/i.test(attempt||''))throw new PostZenError('invalid_input');
 return postZenReceipt(await request(env,'/posts',{method:'POST',headers:{'x-request-id':attempt},body:JSON.stringify({content:job.text,mediaItems:ids.map(x=>({url:url(x,'media.postzen.dev')})),platforms:[{platform:'facebook',accountId:POSTZEN_ACCOUNT}],publishNow:true})},fetcher,true));
}
export async function reconcilePostZen(id,env,fetcher=fetch){
 if(!validId(id))throw new PostZenError('unknown');
 return postZenReceipt(await request(env,'/posts/'+id,{method:'GET'},fetcher),id);
}

export async function probePostZen(env,fetcher=fetch){
 const r=await request(env,'/accounts?platform=facebook&status=connected',{method:'GET'},fetcher);
 return Array.isArray(r.accounts)&&r.accounts.some(a=>a._id===POSTZEN_ACCOUNT&&a.platform==='facebook'&&a.status==='connected'&&a.isActive===true&&(typeof a.profileId==='object'?a.profileId?._id:a.profileId)===PROFILE);
}
