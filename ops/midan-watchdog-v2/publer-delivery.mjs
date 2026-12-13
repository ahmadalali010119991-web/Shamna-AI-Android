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
 if(job?.confirmed!==true||!Array.isArray(ids)||!ids.length||ids.length>30||ids.length!==(job.images?.length||1)||(job.imageExpected===true&&(!Number.isInteger(job.expectedCount)||ids.length!==job.expectedCount))||ids.some(x=>!idOk(x))||typeof job.text!=='string'||!job.text.trim())throw new PublerError('rejected');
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
 const start=Date.parse(attemptedAt);
 if(!idOk(id)||!job?.text?.trim()||!Number.isFinite(start))throw new PublerError('temporary');
 const unresolved={id,state:'submitted'};
 const note=async (stage,details={})=>{try{await env.STUDIO_CACHE?.put('midan-publer-receipt-v2-'+id,JSON.stringify({stage,...details,checkedAt:new Date().toISOString()}),{expirationTtl:86400})}catch{}};
 const sameText=(a,b)=>clean(a).normalize('NFC').replace(/\s+/gu,' ')===clean(b).normalize('NFC').replace(/\s+/gu,' ');
 const since=start-2000,initialEnd=start+15*60*1000,end=Math.min(Date.now(),start+24*60*60*1000);
 let status='unavailable';
 try{const j=await request(env,'/job_status/'+id,{},fetcher);const result=j.data?.result??j.data??j;status=result.status||'missing';}
 catch(e){if(e.kind==='rate_limited'||e.kind==='unconfigured'||(e.status&&e.status!==404&&e.status<500))throw e;}
 if(!['complete','completed','done'].includes(status)&&Date.now()<initialEnd){await note('job_wait',{status});return unresolved;}
 if(end<since)return unresolved;
 const dateOk=p=>{const scheduled=Date.parse(p.scheduled_at),created=Date.parse(p.created_at);return Number.isFinite(scheduled)&&scheduled>=since&&scheduled<=end&&(scheduled<=initialEnd||Number.isFinite(created)&&created>=since&&created<=initialEnd)&&(!Number.isFinite(created)||created>=since);};
 const expected=job.images?.length||1;
 const headline=clean(job.text).split(/\s+/u).slice(0,6).join(' ');
 const scan=async(search)=>{
  const found=new Map();let pages=1;
  for(let page=0;page<pages;page++){
   const query=new URLSearchParams({state:'published_posted',from:new Date(since).toISOString(),to:new Date(end).toISOString(),page:String(page)});
   query.append('account_ids[]',PUBLER_ACCOUNT);if(search)query.set('query',search);
   const result=await request(env,'/posts?'+query,{},fetcher);
   if(!Array.isArray(result.posts))return null;
   pages=Number(result.total_pages??1);
   if(!Number.isInteger(pages)||pages<0||pages>4||(result.total_pages==null&&Number(result.total)>result.posts.length))return null;
   for(const p of result.posts)if(idOk(p.id)&&postAccount(p)===PUBLER_ACCOUNT&&sameText(p.text,job.text)&&dateOk(p)&&facebookLink(p.post_link))found.set(p.id,p);
  }
  return [...found.values()];
 };
 let matches=await scan(headline);
 if(matches===null||matches.length===0)matches=await scan('');
 if(!matches||matches.length!==1){await note('list_match_v3',{count:matches?.length??null,status});return unresolved;}
 const candidate=matches[0],p=await request(env,'/posts/'+candidate.id,{},fetcher);
 const scheduleMatch=Math.abs(Date.parse(p.scheduled_at)-Date.parse(candidate.scheduled_at))<=2000;
 const mediaMatch=!Array.isArray(job.publerMediaIds)||(Array.isArray(p.media)&&job.publerMediaIds.length===p.media.length&&job.publerMediaIds.every((id,i)=>idOk(id)&&p.media[i]?.id===id));
 if(p.id!==candidate.id||postAccount(p)!==PUBLER_ACCOUNT||!sameText(p.text,job.text)||!Array.isArray(p.media)||p.media.length!==expected||!mediaMatch||!facebookLink(p.post_link)||facebookLink(p.post_link)!==facebookLink(candidate.post_link)||!['published','published_posted','posted'].includes(p.state)||!dateOk(p)||!scheduleMatch){await note('detail_unverified_v3',{status,expected,mediaCount:Array.isArray(p.media)?p.media.length:null,mediaMatch,scheduleMatch});return unresolved;}
 await note('verified_v3',{postId:p.id});
 return {id,state:'published',externalUrl:facebookLink(p.post_link)};
}
