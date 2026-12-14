const PAGE='1343527822187968',PLATFORM='facebook-'+PAGE,PROFILE='prof_01m9kzrsy9fz3t3kd69xgaqbw4',ACCOUNT='acc_01m9m2z8a3eggaq757qbeq29c2';
export const isExternalProvider=p=>p==='rizamo'||p==='publora';
const idOk=(p,id)=>typeof id==='string'&&(p==='rizamo'?/^post_[a-zA-Z0-9]{10,80}$/.test(id):/^[a-f0-9]{24}$/.test(id));
const mediaOk=(p,id)=>typeof id==='string'&&(p==='rizamo'?/^med_[a-zA-Z0-9]{10,80}$/.test(id):/^[a-f0-9]{24}$/.test(id));
export class ExternalError extends Error{constructor(kind,status=null,retryAfter=null){super(kind);this.kind=kind;this.status=status;this.retryAfter=retryAfter}}
const fail=(kind='temporary',status=null,retry=null)=>{throw new ExternalError(kind,status,retry)};
const clean=v=>typeof v==='string'?v.normalize('NFC').replace(/\r\n/g,'\n').trim():null;
const same=(a,b)=>clean(a)!==null&&clean(a)===clean(b);
function retry(h){const n=h&&/^\d+$/.test(h)?Number(h):Math.ceil((Date.parse(h||'')-Date.now())/1000);return Math.max(60,Number.isFinite(n)?n:60)}
async function api(p,env,path,method='GET',body=null,key=null,fetcher=fetch,timeout=ms=>AbortSignal.timeout(ms)){
 if(!isExternalProvider(p))fail('unconfigured');
 const token=p==='rizamo'?env.RIZAMO_API_KEY:env.PUBLORA_API_KEY;
 if(!token)fail('unconfigured');
 const base=p==='rizamo'?'https://api.rizamo.com/v1':'https://api.publora.com/api/v1';
 const headers=p==='rizamo'?{Authorization:'Bearer '+token,Accept:'application/json'}:{'x-publora-key':token,Accept:'application/json'};
 if(body!==null)headers['Content-Type']='application/json';
 if(key)headers['Idempotency-Key']=key;
 let r;try{r=await fetcher(base+path,{method,headers,redirect:'manual',signal:timeout(18000),...(body===null?{}:{body:JSON.stringify(body)})})}catch{fail('temporary')}
 if(r.status===429)fail('rate_limited',429,retry(r.headers.get('Retry-After')));
 if(!r.ok)fail(r.status>=500?'temporary':'rejected',r.status);
 try{return await r.json()}catch{fail('temporary',r.status)}
}
function signedUrl(p,id,value,complete=false){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||!u.search)return null;
 if(p==='rizamo')return u.hostname==='api.rizamo.com'&&u.pathname.startsWith('/api/media/')&&(complete||u.pathname.startsWith('/api/media/upload/'))&&u.pathname.split('/').includes(id)?u.href:null;
 return /^brandcraft-media\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(u.hostname)?u.href:null;
 }catch{return null}
}
function photoOk(image){return image?.blob&&['image/jpeg','image/png'].includes(image.blob.type)&&Number.isSafeInteger(image.blob.size)&&image.blob.size>0&&image.blob.size<=10*1024*1024}
function scopeOf(env,p){const s=env.MIDAN_EXTERNAL_CONTEXT_V8;if(!s||s.provider!==p||!/^[-a-f0-9]{36}$/.test(s.attempt)||!/^\d{1,15}$/.test(String(s.messageId)))fail('invalid_input');return s}
function validJob(job){return job?.confirmed===true&&job.hasVideo!==true&&typeof job.text==='string'&&job.text.trim().length>0&&job.text.length<=5000&&!job.albumProgress}
function validIds(p,ids){return Array.isArray(ids)&&ids.length>=1&&ids.length<=10&&new Set(ids).size===ids.length&&ids.every(id=>mediaOk(p,id))}
function rizamoBody(job,ids){if(!validJob(job)||!validIds('rizamo',ids))fail('invalid_input');return {profileId:PROFILE,text:job.text,mediaIds:ids,targets:[{accountId:ACCOUNT,format:'feed'}],status:'draft'}}
export async function createExternalDraft(p,job,ids,env,fetcher=fetch,timeout){
 const s=scopeOf(env,p);if(!validJob(job))fail('invalid_input');
 let j;
 if(p==='rizamo'){
  const body=rizamoBody(job,ids);
  const check=await api(p,env,'/posts/validate','POST',body,'midan-validate-'+s.attempt,fetcher,timeout);
  if(check.ok!==true||!Array.isArray(check.problems)||check.problems.length||!Array.isArray(check.warnings)||check.warnings.length||!Array.isArray(check.targets)||check.targets.length!==1||check.targets[0]?.accountId!==ACCOUNT||check.targets[0]?.network!=='facebook'||(check.targets[0]?.changes||[]).length)fail('invalid_input');
  j=await api(p,env,'/posts','POST',body,'midan-draft-'+s.attempt,fetcher,timeout);
  if(!idOk(p,j.id)||j.status!=='draft'||j.profileId!==PROFILE)fail('temporary');
  return j.id;
 }
 j=await api(p,env,'/create-post','POST',{content:job.text,platforms:[PLATFORM]},'midan-draft-'+s.attempt,fetcher,timeout);
 if(j.success!==true||!idOk(p,j.postGroupId))fail('temporary');
 return j.postGroupId;
}
export async function uploadExternalImage(image,p,env,fetcher=fetch,timeout=ms=>AbortSignal.timeout(ms)){
 if(!photoOk(image))fail('image_unavailable');const s=scopeOf(env,p),seq=s.mediaSequence++;
 const key='midan-media-'+s.attempt+'-'+seq;
 if(p==='publora'){
  if(!idOk(p,s.draftId))fail('invalid_input');
  const name='midan-'+s.messageId+'-'+s.attempt+'-'+seq+(image.blob.type==='image/png'?'.png':'.jpg');
  const j=await api(p,env,'/get-upload-url','POST',{fileName:name,contentType:image.blob.type,postGroupId:s.draftId,type:'image'},key,fetcher,timeout);
  const url=signedUrl(p,j.mediaId,j.uploadUrl);
  if(j.success!==true||!mediaOk(p,j.mediaId)||!url)fail('temporary');
  let r;try{r=await fetcher(url,{method:'PUT',headers:{'Content-Type':image.blob.type},body:image.blob,redirect:'manual',signal:timeout(30000)})}catch{fail('temporary')}
  if(!r.ok)fail(r.status===429?'rate_limited':'temporary',r.status,r.status===429?retry(r.headers.get('Retry-After')):null);
  const c=await api(p,env,'/complete-media/'+j.mediaId,'POST',{},'midan-complete-'+s.attempt+'-'+seq,fetcher,timeout);
  if(c.success!==true||c.mediaFile?._id!==j.mediaId||c.mediaFile?.type!=='image'||c.mediaFile?.status!=='ready')fail('temporary');
  return j.mediaId;
 }
 const j=await api(p,env,'/media','POST',{contentType:image.blob.type,size:image.blob.size,profileId:PROFILE},key,fetcher,timeout);
 const id=j.media?.id,parts=j.upload?.parts;
 if(!mediaOk(p,id)||j.media?.profileId!==PROFILE||!Array.isArray(parts)||!parts.length||parts.length>16||parts.some(x=>!Number.isSafeInteger(x.size)||x.size<=0)||parts.reduce((n,x)=>n+x.size,0)!==image.blob.size)fail('temporary');
 let pos=0;
 for(const part of parts){
  const url=signedUrl(p,id,part.url);if(!url||part.method!=='PUT')fail('temporary');
  const headers={};for(const [k,v] of Object.entries(part.headers||{})){if(k.toLowerCase()!=='content-type'||v!==image.blob.type)fail('temporary');headers[k]=v}
  let r;try{r=await fetcher(url,{method:'PUT',headers,body:image.blob.slice(pos,pos+part.size),redirect:'manual',signal:timeout(30000)})}catch{fail('temporary')}
  if(!r.ok)fail(r.status===429?'rate_limited':'temporary',r.status,r.status===429?retry(r.headers.get('Retry-After')):null);pos+=part.size;
 }
 if(j.upload.complete){const url=signedUrl(p,id,j.upload.complete.url,true);if(!url||j.upload.complete.method!=='POST')fail('temporary');let r;try{r=await fetcher(url,{method:'POST',redirect:'manual',signal:timeout(18000)})}catch{fail('temporary')}if(!r.ok)fail(r.status===429?'rate_limited':'temporary',r.status,r.status===429?retry(r.headers.get('Retry-After')):null)}
 const m=await api(p,env,'/media/'+id,'GET',null,null,fetcher,timeout);
 if(m.id!==id||m.profileId!==PROFILE||m.type!=='image'||m.status!=='ready'||m.size!==image.blob.size||m.contentType!==image.blob.type)fail('temporary');
 return id;
}
function matchingPost(p,id,j,job,ids){
 if(!idOk(p,id)||!validJob(job)||!validIds(p,ids)||!j)return null;
 if(p==='publora'){
  if(j.success!==true||j.postGroupId!==id||!Array.isArray(j.platforms)||j.platforms.length!==1||j.platforms[0]!==PLATFORM||!Array.isArray(j.posts)||j.posts.length!==1||!Array.isArray(j.media)||j.media.length!==ids.length||!ids.every((x,i)=>j.media[i]?.mediaId===x&&j.media[i].type==='image'&&j.media[i].status==='ready'))return null;
  const t=j.posts[0];return t.platform==='facebook'&&t.platformId===PAGE&&same(t.content,job.text)&&t.isThread!==true&&(!t.threadParts||t.threadParts.length===0)?t:null;
 }
 if(j.id!==id||j.profileId!==PROFILE||!same(j.text,job.text)||j.deletedAt||!Array.isArray(j.targets)||j.targets.length!==1||!Array.isArray(j.media)||j.media.length!==ids.length||!ids.every((x,i)=>j.media[i]?.id===x&&j.media[i].type==='image'&&j.media[i].status==='ready')||(j.chain||[]).length)return null;
 const t=j.targets[0];return t.accountId===ACCOUNT&&t.network==='facebook'&&t.format==='feed'&&(!t.text||same(t.text,job.text))&&(!t.media||(t.media.length===ids.length&&ids.every((x,i)=>t.media[i]?.id===x)))&&!(t.chainResults||[]).length?t:null;
}
function facebookPhotoLink(v){try{const u=new URL(v);if(u.protocol!=='https:'||u.username||u.password||u.port||!['facebook.com','www.facebook.com','m.facebook.com'].includes(u.hostname))return null;
 if(new RegExp('^/'+PAGE+'_[0-9]+/?$').test(u.pathname)||/^\/(?:1343527822187968|maydan\.alkhabar|122119610367543143|122119804875543143)\/posts\/[a-zA-Z0-9]+\/?$/.test(u.pathname))return u.href;
 if(u.pathname==='/permalink.php'&&u.searchParams.get('id')===PAGE&&/^[a-zA-Z0-9]+$/.test(u.searchParams.get('story_fbid')||''))return u.href;
 return null}catch{return null}}
function getPath(p,id){if(!idOk(p,id))fail('invalid_input');return p==='rizamo'?'/posts/'+id:'/get-post/'+id}
export async function verifyExternalDraft(p,id,job,ids,env,fetcher=fetch,timeout){
 const j=await api(p,env,getPath(p,id),'GET',null,null,fetcher,timeout);
 const t=matchingPost(p,id,j,job,ids);
 if(!t||j.status!=='draft'||(p==='publora'?(t.postedId||t.permalink||!['draft','pending'].includes(t.status)):(t.url||!['draft','pending'].includes(t.status))))fail('draft_unverified');
 return true;
}
export async function submitExternalDraft(p,id,job,ids,env,attempt,fetcher=fetch,timeout){
 if(!validJob(job)||!validIds(p,ids)||!idOk(p,id)||!attempt)fail('invalid_input');
 await api(p,env,p==='rizamo'?'/posts/'+id+'/publish':'/update-post/'+id,p==='rizamo'?'POST':'PUT',p==='rizamo'?null:{publishNow:true},'midan-publish-'+attempt,fetcher,timeout);
 return {id,state:'submitted',externalUrl:null};
}
export async function reconcileExternalDraft(p,id,env,job,fetcher=fetch,timeout){
 const j=await api(p,env,getPath(p,id),'GET',null,null,fetcher,timeout),t=matchingPost(p,id,j,job,job?.externalMediaIds);
 const unresolved={id,state:'submitted',externalUrl:null};
 if(!t||j.status!=='published'||t.status!=='published')return unresolved;
 let link=facebookPhotoLink(p==='rizamo'?t.url:t.permalink);
 if(p==='rizamo'&&!link&&/^https:\/\/www\.facebook\.com\/122119611507543143\/posts\/[1-9]\d{8,23}\/?$/.test(t.url||''))link='https://www.facebook.com/'+PAGE+'_'+t.url.split('/')[5];
 if(p==='publora'&&!link&&typeof t.postedId==='string'&&new RegExp('^'+PAGE+'_[0-9]+$').test(t.postedId))link='https://www.facebook.com/'+t.postedId;
 return link?{id,state:'published',externalUrl:link}:unresolved;
}
