// Staged adapter; no routing or production activation in this change.
const API='https://zernio.com/api/v1';
export const ZERNIO_ACCOUNT='6b1cb687795da8962686ed95';
export class ZernioError extends Error {
 constructor(kind,retryAfter=null){super(kind);this.kind=kind;this.retryAfter=retryAfter}
}
function validId(x){return typeof x==='string'&&/^[a-f0-9]{24}$/i.test(x)}
function checkedUrl(value,hostCheck){let u;try{u=new URL(value)}catch{throw new ZernioError('invalid_url')}if(u.protocol!=='https:'||u.username||u.password||u.port||!hostCheck(u.hostname))throw new ZernioError('invalid_url');return u.href}
function mediaUrl(x){return checkedUrl(x,h=>h==='media.zernio.com')}
function headers(env){if(!env.ZERNIO_API_KEY)throw new ZernioError('unconfigured');return {Authorization:'Bearer '+env.ZERNIO_API_KEY,'Content-Type':'application/json'}}
async function request(env,path,init,fetcher,submission=false){
 let response;try{response=await fetcher(API+path,{...init,headers:{...headers(env),...init.headers},redirect:'manual',signal:AbortSignal.timeout(25000)})}catch(e){if(e instanceof ZernioError)throw e;throw new ZernioError(submission?'unknown':'temporary')}
 if(response.status===429){const raw=response.headers.get('Retry-After');const seconds=raw&&/^\d+$/.test(raw)?Number(raw):Math.ceil((Date.parse(raw||'')-Date.now())/1000);throw new ZernioError('rate_limited',Math.max(60,Number.isFinite(seconds)?seconds:60));}
 if(!response.ok)throw new ZernioError(submission?'unknown':([401,403,402].includes(response.status)?'unconfigured':'temporary'));
 try{return await response.json()}catch{throw new ZernioError(submission?'unknown':'temporary')}
}
export async function uploadZernio(image,env,fetcher=fetch){
 const type=image?.blob?.type;
 if(!['image/png','image/jpeg'].includes(type)||!image.blob.size||image.blob.size>4000000)throw new ZernioError('image_unavailable');
 const p=await request(env,'/media/presign',{method:'POST',body:JSON.stringify({filename:type==='image/png'?'midan.png':'midan.jpg',contentType:type,size:image.blob.size})},fetcher);
 const url=checkedUrl(p.uploadUrl,h=>h.endsWith('.r2.cloudflarestorage.com'));
 const publicUrl=mediaUrl(p.publicUrl);
 let r;try{r=await fetcher(url,{method:'PUT',headers:{'Content-Type':type},body:image.blob,redirect:'manual',signal:AbortSignal.timeout(25000)})}catch{throw new ZernioError('temporary')}
 if(!r.ok)throw new ZernioError('image_unavailable');return publicUrl
}
export function zernioReceipt(data,expectedId=null){
 const p=data?.post;
 if(!validId(p?._id)||(expectedId&&p._id!==expectedId))throw new ZernioError('unknown');
 const targets=p.platforms;
 if(!Array.isArray(targets)||targets.length!==1||targets[0].platform!=='facebook')throw new ZernioError('unknown');
 const t=targets[0];
 if(t.accountId!=null&&(typeof t.accountId==='object'?t.accountId._id:t.accountId)!==ZERNIO_ACCOUNT)throw new ZernioError('unknown');
 let externalUrl=null;
 if(t.platformPostUrl){externalUrl=checkedUrl(t.platformPostUrl,h=>h==='facebook.com'||h.endsWith('.facebook.com'))}
 const state=t.status==='published'&&p.status==='published'&&externalUrl?'published':t.status==='failed'&&p.status==='failed'&&!externalUrl&&!t.platformPostId?'failed':'submitted';
 return {id:p._id,state,externalUrl}
}
export async function submitZernio(job,urls,env,attempt,fetcher=fetch){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(attempt||'')||!job?.confirmed||!job.text?.trim()||!Array.isArray(urls)||urls.length<1||urls.length>10)throw new ZernioError('invalid_input');
 const body={content:job.text,mediaItems:urls.map(url=>({type:'image',url:mediaUrl(url)})),platforms:[{platform:'facebook',accountId:ZERNIO_ACCOUNT}],publishNow:true};
 return zernioReceipt(await request(env,'/posts',{method:'POST',headers:{'Idempotency-Key':attempt,'x-request-id':attempt},body:JSON.stringify(body)},fetcher,true))
}
export async function reconcileZernio(id,env,fetcher=fetch){if(!validId(id))throw new ZernioError('unknown');return zernioReceipt(await request(env,'/posts/'+id,{method:'GET'},fetcher),id)}

// Dedicated video adapter; caller must reserve the durable delivery record before submission.
function approvedVideoJob(job){
 return job?.confirmed===true&&job.hasVideo===true&&job.mediaRightsVerified===true&&
 /^(?:private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$/.test(job.sourceKey||'')&&
 typeof job.text==='string'&&job.text.trim().length>0&&
 /^[0-9a-f]{64}$/.test(job.outputSha256||'');
}
export async function uploadZernioVideo(job,video,env,fetcher=fetch){
 if(!approvedVideoJob(job)||video?.blob?.type!=='video/mp4'||video.blob.size<64||video.blob.size>48*1024*1024)throw new ZernioError('invalid_input');
 const data=await video.blob.arrayBuffer();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==job.outputSha256)throw new ZernioError('invalid_input');
 const p=await request(env,'/media/presign',{method:'POST',body:JSON.stringify({filename:'midan.mp4',contentType:'video/mp4',size:video.blob.size})},fetcher);
 const url=checkedUrl(p.uploadUrl,h=>h.endsWith('.r2.cloudflarestorage.com')),publicUrl=mediaUrl(p.publicUrl);
 let r;try{r=await fetcher(url,{method:'PUT',headers:{'Content-Type':'video/mp4'},body:video.blob,redirect:'manual',signal:AbortSignal.timeout(90000)})}catch{throw new ZernioError('temporary')}
 if(!r.ok)throw new ZernioError('temporary');return publicUrl;
}
export async function submitZernioVideo(job,url,env,attempt,fetcher=fetch){
 if(!approvedVideoJob(job)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(attempt||''))throw new ZernioError('invalid_input');
 const body={content:job.text,mediaItems:[{type:'video',url:mediaUrl(url)}],platforms:[{platform:'facebook',accountId:ZERNIO_ACCOUNT}],publishNow:true};
 return zernioReceipt(await request(env,'/posts',{method:'POST',headers:{'Idempotency-Key':attempt,'x-request-id':attempt},body:JSON.stringify(body)},fetcher,true));
}
