// Publer Business adapter. Uses only documented endpoints; no credentials in source.
const API='https://app.publer.com/api/v1';
export const PUBLER_WORKSPACE='6b1d841bbe430fb0b08e0083';
export const PUBLER_ACCOUNT='6b1d8446973f13beaf7ff4ef';
const PAGE='1343527822187968';
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{24}$/.test(x);
export class PublerError extends Error{constructor(kind,retryAfter=null,status=null,category=null){super(kind);this.kind=kind;this.retryAfter=retryAfter;this.status=status;this.category=category}}
async function request(env,path,init={},fetcher=fetch,submission=false){
 if(!env.PUBLER_API_KEY)throw new PublerError('unconfigured');
 let r;
 try{r=await fetcher(API+path,{...init,headers:{Authorization:'Bearer-API '+env.PUBLER_API_KEY,'Publer-Workspace-Id':PUBLER_WORKSPACE,Accept:'application/json',...init.headers},redirect:'manual',signal:AbortSignal.timeout(25000)})}catch{throw new PublerError(submission?'unknown':'temporary')}
 if(r.status===429){const raw=r.headers.get('Retry-After');const n=raw&&/^\d+$/.test(raw)?Number(raw):Math.ceil((Date.parse(raw||'')-Date.now())/1000);throw new PublerError('rate_limited',Math.max(60,Number.isFinite(n)?n:60))}
 if(!r.ok){
  let category='http_error';
  if(!submission){try{const x=await r.json();const t=JSON.stringify([x.errors,x.error,x.message]).slice(0,3000).toLowerCase();category=/spam|abuse|quota|rate.limit|daily.limit|restricted|suspend/.test(t)?'policy_or_quota':/scope|permission|unauthoriz|forbidden/.test(t)?'permission':/plan|subscription|billing/.test(t)?'plan':/dimension|width|height|resolution|too.small/.test(t)?'dimensions':/file|image|media|format|multipart|upload/.test(t)?'media_payload':'http_error'}catch{}}
  throw new PublerError(submission?'unknown':r.status>=500?'temporary':'rejected',null,r.status,category);
 }
 try{return await r.json()}catch{throw new PublerError(submission?'unknown':'temporary')}
}
export async function uploadPubler(image,env,fetcher=fetch){
 if(!image?.blob||!['image/jpeg','image/png'].includes(image.blob.type)||image.blob.size<1||image.blob.size>10*1024*1024)throw new PublerError('image_unavailable');
 // The documented default is false for both optional fields; only the file is needed.
 const f=new FormData();f.append('file',image.blob,image.name);
 const j=await request(env,'/media',{method:'POST',body:f},fetcher);
 if(!idOk(j.id)||j.type!=='photo')throw new PublerError('image_unavailable');
 return j.id;
}
export function publerBody(job,ids){
 if(job?.confirmed!==true||!Array.isArray(ids)||!ids.length||ids.length!==(job.images?.length||1)||ids.some(x=>!idOk(x))||typeof job.text!=='string'||!job.text.trim())throw new PublerError('rejected');
 return {bulk:{state:'scheduled',posts:[{networks:{facebook:{type:'photo',text:job.text,media:ids.map(id=>({id,type:'photo'}))}},accounts:[{id:PUBLER_ACCOUNT}]}]}};
}
export async function submitPubler(job,ids,env,fetcher=fetch){
 const body=publerBody(job,ids);
 const j=await request(env,'/posts/schedule/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},fetcher,true);
 if(!idOk(j.job_id))throw new PublerError('unknown');
 return {id:j.job_id,state:'submitted',externalUrl:null};
}
// Facebook sometimes returns a numeric actor alias rather than the Graph page ID.
// These aliases were observed on receipts for this exact connected page.
const PAGE_ALIASES=new Set([PAGE,'122119610367543143','122119804875543143']);
function facebookLink(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||!['www.facebook.com','facebook.com','m.facebook.com'].includes(u.hostname)||u.username||u.password||u.port)return null;
 const p=u.pathname,m=p.match(/^\/(\d+)\/posts\/([a-zA-Z0-9]+)\/?$/);
 if(m&&PAGE_ALIASES.has(m[1]))return u.href;
 if(new RegExp('^/'+PAGE+'_[0-9]+$').test(p)||p==='/permalink.php'&&PAGE_ALIASES.has(u.searchParams.get('id'))&&/^[a-zA-Z0-9]+$/.test(u.searchParams.get('story_fbid')||''))return u.href;
 return null}catch{return null}
}
const clean=t=>String(t||'').replace(/\r\n/g,'\n').trim();
const postAccount=p=>p?.account_id??p?.account?.id;
export async function reconcilePubler(id,env,job,attemptedAt,fetcher=fetch){
 if(!idOk(id)||!job||!Number.isFinite(Date.parse(attemptedAt)))throw new PublerError('temporary');
 const unresolved={id,state:'submitted'};
 const note=async (stage,details={})=>{try{await env.STUDIO_CACHE?.put('midan-publer-receipt-v2-'+id,JSON.stringify({stage,...details,checkedAt:new Date().toISOString()}),{expirationTtl:86400})}catch{}};
 // Publer removes the payload after the first complete response. A missing payload
 // is not a success or failure; verify the actual published post separately.
 const j=await request(env,'/job_status/'+id,{},fetcher);
 const result=j.data?.result??j.data??j;
 const status=result.status;
 if(!['complete','completed'].includes(status)){await note('job_wait',{status:['queued','working','retrying','interrupted','failed'].includes(status)?status:'unexpected'});return unresolved;}
 const failures=result.payload?.failures;
 if(failures!=null&&(typeof failures!=='object'||Object.keys(failures).length)){await note('job_failure');return unresolved;}
 const since=new Date(Date.parse(attemptedAt)-2000).toISOString();
 const cutoff=Date.parse(attemptedAt)+15*60*1000;
 const query=new URLSearchParams({state:'published_posted',from:since,to:new Date(Math.min(Date.now(),cutoff)).toISOString(),page:'0'});
 query.append('account_ids[]',PUBLER_ACCOUNT);
 const posts=await request(env,'/posts?'+query,{},fetcher);
 if(!Array.isArray(posts.posts)||Number(posts.total_pages||1)>1){await note('list_unverified',{hasList:Array.isArray(posts.posts),pages:Number(posts.total_pages||1)});return unresolved;}
 const matches=posts.posts.filter(p=>postAccount(p)===PUBLER_ACCOUNT&&idOk(p.id)&&clean(p.text)===clean(job.text)&&facebookLink(p.post_link)&&Date.parse(p.scheduled_at)>=Date.parse(since)&&Date.parse(p.scheduled_at)<=cutoff);
 if(matches.length!==1){await note('list_match',{count:posts.posts.length,exactText:posts.posts.filter(p=>clean(p.text)===clean(job.text)).length,matched:matches.length});return unresolved;}
 const p=await request(env,'/posts/'+matches[0].id,{},fetcher);
 // The detail response may omit created_at. The list's scheduled_at is documented;
 // require the detail to independently confirm the same publication time when present.
 const count=job.images?.length||1,scheduled=Date.parse(p.scheduled_at),listed=Date.parse(matches[0].scheduled_at);
 const validSchedule=Number.isFinite(scheduled)&&Number.isFinite(listed)&&Math.abs(scheduled-listed)<=2000&&scheduled>=Date.parse(since)&&scheduled<=cutoff;
 if(p.id!==matches[0].id||postAccount(p)!==PUBLER_ACCOUNT||clean(p.text)!==clean(job.text)||!Array.isArray(p.media)||p.media.length!==count||!facebookLink(p.post_link)||facebookLink(p.post_link)!==facebookLink(matches[0].post_link)||!['published','published_posted','posted'].includes(p.state)||!validSchedule){await note('detail_unverified',{account:postAccount(p)===PUBLER_ACCOUNT,text:clean(p.text)===clean(job.text),mediaCount:Array.isArray(p.media)?p.media.length:null,expected:count,link:!!facebookLink(p.post_link),state:['published','published_posted','posted'].includes(p.state),scheduled:validSchedule,detailHasSchedule:Number.isFinite(scheduled),scheduleDeltaMs:Number.isFinite(scheduled)&&Number.isFinite(listed)?Math.abs(scheduled-listed):null});return unresolved;}
 await note('verified');
 return {id,state:'published',externalUrl:facebookLink(p.post_link)};
}
