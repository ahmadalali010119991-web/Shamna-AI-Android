import {uploadZernio,submitZernio,reconcileZernio,ZernioError} from './zernio-delivery.mjs';
import {uploadPostZen,submitPostZen,reconcilePostZen,PostZenError} from './postzen-delivery.mjs';
import {woopDailyQuotaDenied} from './quota-policy.mjs';
import {uploadPubler,submitPubler,reconcilePubler,PublerError} from './publer-delivery.mjs';
// Independent Facebook delivery adapter. No Telegram mutation. No credentials in source.
export const IDS=Object.freeze({page:"1343527822187968",woop:"204727252389199872",project:"204726143981453312",buffer:"6b1b2ce15ead0a865d8a3489",org:"6b1b2a31a418c28a3d820030"});
const ARCHIVE="https://midan-archive.midan-khabar.workers.dev";
export function route(j, bufferAvailable=true){
  if(!j || !/^[1-9]\d{0,15}$/.test(String(j.messageId)) || j.confirmed!==true) return "hold";
  if(j.hasVideo===true || /video|reel|mixed/i.test(String(j.mediaKind||""))) return "manual_video";
  if(typeof j.text!=="string"||!j.text.trim())return "hold";
  if(j.imageExpected===true && (!Array.isArray(j.images)||!j.images.length))return "hold";
  if(Array.isArray(j.images)&&j.images.some(x=>!validImage(x)))return "hold";
  if(Array.isArray(j.images)&&j.images.some(x=>scheduledImage(x)&&(!['rates','awareness'].includes(j.kind)||x!==scheduledImageUrl(j.messageId))))return 'hold';
  const special=["rates","awareness"].includes(j.kind)||["urgent","critical","important","high","عاجل","هام"].includes(String(j.priority||"").toLowerCase());
  return special&&bufferAvailable?"buffer":"woop";
}
export function scheduledImageUrl(id){return 'https://publisher.internal/internal/facebook-scheduled-photo/'+String(id)}
function scheduledImage(raw){try{const u=new URL(raw);return u.origin==='https://publisher.internal'&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/internal\/facebook-scheduled-photo\/[1-9]\d{0,14}$/.test(u.pathname)}catch{return false}}
export function validImage(raw){
 if(scheduledImage(raw))return true;
 try{const u=new URL(raw);return u.origin===ARCHIVE&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/media\/(?:final-cards\/[a-f0-9]{64}\.(?:jpg|jpeg|png)|awareness\/[1-9]\d?\.png|channel\/[1-9]\d*\/photo(?:\/[1-9]\d*)?)$/.test(u.pathname)}catch{return false}
}
export class DeliveryError extends Error{constructor(kind,retryAfter=null,status=null,category=null){super(kind);this.kind=kind;this.retryAfter=retryAfter;this.status=status;this.category=category}}
const safeId=(x)=>{if(!/^[a-zA-Z0-9_-]{1,120}$/.test(String(x||"")))throw new DeliveryError("unknown");return String(x)};
const headers=(key)=>{if(!key)throw new DeliveryError("unconfigured");return {"Authorization":"Bearer "+key}};
async function responseJson(r,submission=false){
 if(!r.ok){if(r.status===429)throw new DeliveryError("rate_limited");if([400,401,403,404,413,415,422].includes(r.status))throw new DeliveryError("rejected");throw new DeliveryError(submission?"unknown":"temporary");}
 try{return await r.json()}catch{throw new DeliveryError(submission?"unknown":"temporary")}
}
async function request(fetcher,url,init,submission=false){
 let r;try{r=await fetcher(url,{...init,redirect:"manual",signal:AbortSignal.timeout(!submission&&init.body?.type==="video/mp4"?90000:25000)})}catch{throw new DeliveryError(submission?"unknown":"temporary")};
 return responseJson(r,submission)
}
async function loadImage(url,fetcher){
 if(!validImage(url))throw new DeliveryError("rejected");
 let r;try{r=await fetcher(url,{redirect:"manual",signal:AbortSignal.timeout(20000)})}catch{throw new DeliveryError("temporary")}
 const mime=(r.headers.get("content-type")||"").split(";")[0];
 if(!r.ok||!["image/jpeg","image/png"].includes(mime))throw new DeliveryError("image_unavailable");
 const limit=10*1024*1024;const declared=Number(r.headers.get("content-length")||0);
 if(declared>limit)throw new DeliveryError("image_unavailable");
 const reader=r.body?.getReader();if(!reader)throw new DeliveryError("image_unavailable");
 let n=0,parts=[];try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>limit){await reader.cancel();throw new DeliveryError("image_unavailable")}parts.push(value)}}finally{reader.releaseLock()}
 if(!n)throw new DeliveryError("image_unavailable");
 return {blob:new Blob(parts,{type:mime}),name:mime==="image/png"?"midan.png":"midan.jpg"};
}
export async function uploadWoop(image,env,fetcher=fetch){
 const f=new FormData();f.append("file",image.blob,image.name);
 const r=await request(fetcher,"https://api.woopsocial.com/v1/media?projectId="+IDS.project,{method:"POST",headers:headers(env.WOOPSOCIAL_API_KEY),body:f});
 return safeId(r.mediaId)
}
export async function uploadBuffer(image,env,fetcher=fetch){
 const r=await request(fetcher,"https://uploads.buffer.com/uploads",{method:"POST",headers:{...headers(env.BUFFER_API_KEY),"Tus-Resumable":"1.0.0","Content-Type":"application/offset+octet-stream","Upload-Length":String(image.blob.size),"Upload-Metadata":"filename "+btoa(image.name)+",organizationId "+btoa(IDS.org)},body:image.blob});
 if(r.status!=="ready")throw new DeliveryError("image_unavailable");
 return safeId(r.id)
}
export async function uploadProviderImage(image,provider,env,fetcher=fetch){
 if(provider==='publer'){try{return await uploadPubler(image,env,fetcher)}catch(e){throw new DeliveryError(e instanceof PublerError?e.kind:'temporary',e instanceof PublerError?e.retryAfter:null,e instanceof PublerError?e.status:null,e instanceof PublerError?e.category:null)}}
 if(provider==='buffer')return uploadBuffer(image,env,fetcher);
 if(provider==='woop')return uploadWoop(image,env,fetcher);
 if(provider==='postzen'){try{return await uploadPostZen(image,env,fetcher)}catch(e){throw new DeliveryError(e instanceof PostZenError?e.kind:'temporary')}}
 if(provider==='zernio'){try{return await uploadZernio(image,env,fetcher)}catch(e){throw new DeliveryError(e instanceof ZernioError?e.kind:'temporary',e instanceof ZernioError?e.retryAfter:null)}}
 throw new DeliveryError('unconfigured');
}
export async function prepareMedia(job,provider,env,fetcher=fetch,imageFetcher=fetcher){
 if(Array.isArray(job.images)&&job.images.length>30)throw new DeliveryError('invalid_input');
 const ids=[];
 // Publer supports full Facebook photo sets. Cache approved media progress in bounded
 // batches so a long upload cannot exhaust a single free Worker execution.
 if(provider==='publer'&&env.STUDIO_CACHE){
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([job.messageId,job.images,job.text])))),v=>v.toString(16).padStart(2,'0')).join('');
  const started=Date.now();let uploaded=0;
  for(const [i,url] of (job.images||[]).entries()){
   const key='midan-publer-media-v1-'+digest+'-'+i;
   let id=await env.STUDIO_CACHE.get(key);
   if(!/^[a-f0-9]{24}$/.test(id||'')){
    if(uploaded>=3||Date.now()-started>12000)throw new DeliveryError('media_continue');
    const img=await loadImage(url,imageFetcher);id=await uploadProviderImage(img,provider,env,fetcher);
    await env.STUDIO_CACHE.put(key,id,{expirationTtl:604800});uploaded++;
   }
   ids.push(id);
  }
  return ids;
 }
 for(const url of job.images||[]){const img=await loadImage(url,imageFetcher);ids.push(await uploadProviderImage(img,provider,env,fetcher))}
 return ids
}
export function woopBody(job,ids){
 return {content:[{text:job.text,...(ids.length?{media:ids.map(mediaId=>({type:"MEDIA_LIBRARY",mediaId}))}:{})}],schedule:{type:"PUBLISH_NOW"},autoDeleteMediaAfterPublish:ids.length>0,socialAccounts:[{platform:"FACEBOOK",postType:ids.length?"IMAGE":"TEXT_ONLY",socialAccountId:IDS.woop}]}
}
export function bufferMutation(job,ids,draft=false){
 const assets=ids.map(id=>"{image:{id:"+JSON.stringify(id)+"}}").join(",");
 return "mutation { createPost(input:{text:"+JSON.stringify(job.text)+",channelId:"+JSON.stringify(IDS.buffer)+",schedulingType:automatic,mode:"+(draft?"addToQueue,saveToDraft:true":"shareNow")+",metadata:{facebook:{type:post}},assets:["+assets+"]}){... on PostActionSuccess { post { id status externalLink } } ... on MutationError { message } } }";
}
export async function submit(job,provider,ids,env,fetcher=fetch,attempt=null){
 if(!Array.isArray(ids)||!ids.length||ids.length>30||ids.some(x=>typeof x!=="string"||!x.trim()))throw new DeliveryError("image_required");
 if(provider==='publer'){try{return await submitPubler(job,ids,env,fetcher)}catch(e){throw new DeliveryError(e instanceof PublerError?e.kind:'unknown',e instanceof PublerError?e.retryAfter:null)}}
 if(provider==='postzen'){try{return await submitPostZen(job,ids,env,attempt,fetcher)}catch(e){throw new DeliveryError(e instanceof PostZenError?e.kind:'unknown')}}
 if(provider==="zernio"){try{return await submitZernio(job,ids,env,attempt,fetcher)}catch(e){throw new DeliveryError(e instanceof ZernioError?e.kind:"unknown",e instanceof ZernioError?e.retryAfter:null)}}
 if(provider==="woop"){
   const r=await request(fetcher,"https://api.woopsocial.com/v1/posts",{method:"POST",headers:{...headers(env.WOOPSOCIAL_API_KEY),"Content-Type":"application/json"},body:JSON.stringify(woopBody(job,ids))},true);
   const child=r.socialAccountPosts?.find(x=>x.socialAccountId===IDS.woop);
   return {id:safeId(r.id),state:child?.deliveryStatus==="PUBLISHED"?"published":child?.deliveryStatus==="FAILED"?"failed":"submitted",externalUrl:child?.externalPostUrl||null,...(woopDailyQuotaDenied(child)?{quotaDenied:true}:{})}
 }
 if(provider!=="buffer")throw new DeliveryError("unconfigured");
 const r=await request(fetcher,"https://api.buffer.com",{method:"POST",headers:{...headers(env.BUFFER_API_KEY),"Content-Type":"application/json"},body:JSON.stringify({query:bufferMutation(job,ids)})},true);
 const p=r.data?.createPost?.post;if(!p){throw new DeliveryError(r.data?.createPost?.message?"rejected":"unknown")}
 return {id:safeId(p.id),state:p.status==="sent"?"published":"submitted",externalUrl:p.externalLink||null}
}
export async function reconcile(provider,id,env,fetcher=fetch,job=null,attemptedAt=null){
 safeId(id);
 if(provider==='publer'){try{return await reconcilePubler(id,env,job,attemptedAt,fetcher)}catch(e){throw new DeliveryError(e instanceof PublerError?e.kind:'temporary',e instanceof PublerError?e.retryAfter:null,e instanceof PublerError?e.status:null,e instanceof PublerError?e.category:null)}}
 if(provider==='postzen'){try{return await reconcilePostZen(id,env,fetcher)}catch(e){throw new DeliveryError(e instanceof PostZenError?e.kind:'temporary')}}
 if(provider==="zernio"){try{return await reconcileZernio(id,env,fetcher)}catch(e){throw new DeliveryError(e instanceof ZernioError?e.kind:"temporary")}}
 if(provider==="woop"){
 const r=await request(fetcher,"https://api.woopsocial.com/v1/posts/"+id,{headers:headers(env.WOOPSOCIAL_API_KEY)});
 const p=r.socialAccountPosts?.find(x=>x.socialAccountId===IDS.woop);
 return {state:p?.deliveryStatus==="PUBLISHED"?"published":p?.deliveryStatus==="FAILED"?"failed":"submitted",externalUrl:p?.externalPostUrl||null,...(woopDailyQuotaDenied(p)?{quotaDenied:true}:{})};
 }
 if(provider!=="buffer")throw new DeliveryError("unconfigured");
 const r=await request(fetcher,"https://api.buffer.com",{method:"POST",headers:{...headers(env.BUFFER_API_KEY),"Content-Type":"application/json"},body:JSON.stringify({query:"query { post(input:{id:"+JSON.stringify(id)+"}){id status externalLink} }"})});
 const p=r.data?.post;if(!p)throw new DeliveryError("temporary");
 return {state:p.status==="sent"?"published":p.status==="error"?"failed":"submitted",externalUrl:p.externalLink||null};
}
// A persistent ledger MUST atomically claim the message and persist submission intent
// before submit(). An unknown outcome is never blindly retried or sent via another provider.

// Fetch only approved card paths via private archive service binding; never open website access.
export function archiveMediaFetcher(env,job=null){return async (url,init={})=>{
 if(!validImage(url)||!env.ARCHIVE_MEDIA)throw new DeliveryError("image_unavailable");
 const u=new URL(url);
 if(scheduledImage(url)){if(!env.SCHEDULED_MEDIA)throw new DeliveryError('image_unavailable');return env.SCHEDULED_MEDIA.fetch(new Request(url,{method:'GET',signal:init.signal,redirect:'manual'}))}
 if(job?.kind==='awareness'&&job.awarenessAssetId!=null){
  const id=job.awarenessAssetId,size=job.awarenessBytes,sha=job.awarenessSha256;
  if(!Number.isInteger(id)||id<1||id>53||!Number.isInteger(size)||size<8||size>8388608||!(/^[a-f0-9]{64}$/).test(sha)||u.pathname!=='/media/awareness/'+id+'.png')throw new DeliveryError('image_unavailable');
  const r=await env.ARCHIVE_MEDIA.fetch(new Request('https://archive.internal/media/awareness-original/'+id+'.png',{method:'GET',signal:init.signal,redirect:'manual'}));
  if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='image/png'||Number(r.headers.get('content-length'))!==size||!r.body){await r.body?.cancel();throw new DeliveryError('image_unavailable')}
  const bytes=new Uint8Array(size),reader=r.body.getReader();let n=0;
  try{for(;;){const x=await reader.read();if(x.done)break;if(n+x.value.length>size){await reader.cancel();throw new DeliveryError('image_unavailable')}bytes.set(x.value,n);n+=x.value.length}}finally{reader.releaseLock()}
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(n!==size||actual!==sha||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw new DeliveryError('image_unavailable');
  return new Response(bytes,{headers:{'content-type':'image/png','content-length':String(size),'cache-control':'no-store'}})
 }
 return env.ARCHIVE_MEDIA.fetch(new Request("https://archive.internal"+u.pathname,{method:"GET",signal:init.signal,redirect:"manual"}))
}}
