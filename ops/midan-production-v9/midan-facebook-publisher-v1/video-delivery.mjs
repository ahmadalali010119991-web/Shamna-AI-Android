
// The existing quota policy is the only authority for provider eligibility.
// An unsupported or unverified video route is not treated as available.
import {providerBudget,quotaProvider} from './quota-policy.mjs';
import {uploadZernioVideo,submitZernioVideo} from './zernio-delivery.mjs';
import {uploadPublerVideo,submitPublerVideo} from './publer-delivery.mjs';
import {IDS,DeliveryError,uploadWoop,uploadBuffer} from './facebook-delivery.mjs';
import {woopDailyQuotaDenied} from './quota-policy.mjs';
const validJob=j=>j?.confirmed===true&&j.hasVideo===true&&j.mediaRightsVerified===true&&/^(?:private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$/.test(j.sourceKey||'')&&typeof j.text==='string'&&j.text.trim()&&/^[a-f0-9]{64}$/.test(j.outputSha256||'');
export function videoProvider(usage,limit,availability,verified,first=true){
 const budget=providerBudget(usage,limit,availability);
 for(const p of ['zernio','publer','woop','buffer','postzen','rizamo','publora'])if(verified?.[p]!==true)budget[p]=false;
 if(!budget.buffer)budget.bufferRoutine=false;
 return quotaProvider(null,budget,true,first);
}
export function woopVideoBody(job,id){
 if(!validJob(job)||!/^[A-Za-z0-9_-]{1,120}$/.test(id||''))throw new DeliveryError('invalid_input');
 return {content:[{text:job.text,media:[{type:'MEDIA_LIBRARY',mediaId:id}]}],schedule:{type:'PUBLISH_NOW'},autoDeleteMediaAfterPublish:true,socialAccounts:[{platform:'FACEBOOK',postType:'VIDEO',socialAccountId:IDS.woop}]};
}
export function bufferVideoMutation(job,id){
 if(!validJob(job)||!/^[A-Za-z0-9_-]{1,120}$/.test(id||''))throw new DeliveryError('invalid_input');
 return 'mutation { createPost(input:{text:'+JSON.stringify(job.text)+',channelId:'+JSON.stringify(IDS.buffer)+',schedulingType:automatic,mode:shareNow,metadata:{facebook:{type:post}},assets:[{video:{id:'+JSON.stringify(id)+'}}]}){... on PostActionSuccess { post { id status externalLink } } ... on MutationError { message } } }';
}
async function verify(job,video){if(!validJob(job)||video?.blob?.type!=='video/mp4'||video.blob.size<64||video.blob.size>48*1024*1024)throw new DeliveryError('invalid_input');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await video.blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');if(hash!==job.outputSha256)throw new DeliveryError('invalid_input');}
export async function uploadVideo(job,video,provider,env,fetcher=fetch){
 await verify(job,video);const file={blob:video.blob,name:'midan.mp4'};
 if(provider==='zernio')return uploadZernioVideo(job,file,env,fetcher);
 if(provider==='publer')return uploadPublerVideo(job,file,env,fetcher);
 if(provider==='woop')return uploadWoop(file,env,fetcher);
 if(provider==='buffer')return uploadBuffer(file,env,fetcher);
 throw new DeliveryError('unconfigured');
}
// Must only be called after the caller persists an attempt under the shared page lock.
export async function submitVideo(job,media,provider,env,attempt,fetcher=fetch){
 if(!validJob(job)||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(attempt||''))throw new DeliveryError('invalid_input');
 if(provider==='zernio')return submitZernioVideo(job,media,env,attempt,fetcher);
 if(provider==='publer')return submitPublerVideo(job,media,env,fetcher);
 const woop=provider==='woop';if(!woop&&provider!=='buffer')throw new DeliveryError('unconfigured');
 const key=woop?env.WOOPSOCIAL_API_KEY:env.BUFFER_API_KEY;if(!key)throw new DeliveryError('unconfigured');
 const body=woop?woopVideoBody(job,media):{query:bufferVideoMutation(job,media)};
 let r;try{r=await fetcher(woop?'https://api.woopsocial.com/v1/posts':'https://api.buffer.com',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(25000)})}catch{throw new DeliveryError('unknown')}
 if(!r.ok)throw new DeliveryError('unknown');
 let x;try{x=await r.json()}catch{throw new DeliveryError('unknown')}
 const id=woop?x.id:x.data?.createPost?.post?.id;if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(id))throw new DeliveryError('unknown');
 const child=woop?x.socialAccountPosts?.find(p=>p.socialAccountId===IDS.woop):x.data.createPost.post;
 const url=woop?child?.externalPostUrl:child?.externalLink;
 let externalUrl=null;try{const u=new URL(url);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(u.hostname==='facebook.com'||u.hostname.endsWith('.facebook.com')))externalUrl=u.href}catch{}
 const published=(woop?child?.deliveryStatus==='PUBLISHED':child?.status==='sent')&&externalUrl;
 return {id,state:published?'published':'submitted',externalUrl,...(woop&&woopDailyQuotaDenied(child)?{quotaDenied:true}:{})};
}
