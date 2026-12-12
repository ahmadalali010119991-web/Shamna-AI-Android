// Publer Business adapter. Uses only documented endpoints; no credentials in source.
const API='https://app.publer.com/api/v1';
export const PUBLER_WORKSPACE='6b1d841bbe430fb0b08e0083';
export const PUBLER_ACCOUNT='6b1d8446973f13beaf7ff4ef';
const PAGE='1343527822187968';
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{24}$/.test(x);
export class PublerError extends Error{constructor(kind,retryAfter=null){super(kind);this.kind=kind;this.retryAfter=retryAfter}}
async function request(env,path,init={},fetcher=fetch,submission=false){
 if(!env.PUBLER_API_KEY)throw new PublerError('unconfigured');
 let r;
 try{r=await fetcher(API+path,{...init,headers:{Authorization:'Bearer-API '+env.PUBLER_API_KEY,'Publer-Workspace-Id':PUBLER_WORKSPACE,Accept:'application/json',...init.headers},redirect:'manual',signal:AbortSignal.timeout(25000)})}catch{throw new PublerError(submission?'unknown':'temporary')}
 if(r.status===429){const raw=r.headers.get('Retry-After');const n=raw&&/^\d+$/.test(raw)?Number(raw):Math.ceil((Date.parse(raw||'')-Date.now())/1000);throw new PublerError('rate_limited',Math.max(60,Number.isFinite(n)?n:60))}
 if(!r.ok)throw new PublerError(submission?'unknown':r.status>=500?'temporary':'rejected');
 try{return await r.json()}catch{throw new PublerError(submission?'unknown':'temporary')}
}
export async function uploadPubler(image,env,fetcher=fetch){
 if(!image?.blob||!['image/jpeg','image/png'].includes(image.blob.type)||image.blob.size<1||image.blob.size>10*1024*1024)throw new PublerError('image_unavailable');
 const f=new FormData();f.append('file',image.blob,image.name);f.append('direct_upload','true');f.append('in_library','false');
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
function facebookLink(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||!['www.facebook.com','facebook.com','m.facebook.com'].includes(u.hostname)||u.username||u.password)return null;
 const p=u.pathname;
 if(new RegExp('^/'+PAGE+'(?:/posts/[a-zA-Z0-9]+|_[0-9]+)
 return null}catch{return null}
}
const clean=t=>String(t||'').replace(/\r\n/g,'\n').trim();
export async function reconcilePubler(id,env,job,attemptedAt,fetcher=fetch){
 if(!idOk(id)||!job||!Number.isFinite(Date.parse(attemptedAt)))throw new PublerError('temporary');
 const j=await request(env,'/job_status/'+id,{},fetcher);
 const result=j.data?.result??j.data??j;
 const status=result.status;
 // An uncertain/failed job is never automatically replayed.
 if(!['complete','completed'].includes(status))return {id,state:'submitted'};
 const failures=result.payload?.failures;
 if(failures==null||typeof failures!=='object'||Object.keys(failures).length)return {id,state:'submitted'};
 const since=new Date(Date.parse(attemptedAt)-60000).toISOString();
 const query=new URLSearchParams({state:'published_posted',from:since,to:new Date().toISOString(),page:'0'});
 query.append('account_ids[]',PUBLER_ACCOUNT);
 const posts=await request(env,'/posts?'+query,{},fetcher);
 if(!Array.isArray(posts.posts))return {id,state:'submitted'};
 const matches=posts.posts.filter(p=>p.account_id===PUBLER_ACCOUNT&&idOk(p.id)&&clean(p.text)===clean(job.text)&&facebookLink(p.post_link)&&Date.parse(p.scheduled_at)>=Date.parse(since));
 if(matches.length!==1)return {id,state:'submitted'};
 const p=await request(env,'/posts/'+matches[0].id,{},fetcher);
 const count=job.images?.length||1;
 if(p.id!==matches[0].id||p.account_id!==PUBLER_ACCOUNT||clean(p.text)!==clean(job.text)||!Array.isArray(p.media)||p.media.length!==count||!facebookLink(p.post_link)||!['published','published_posted','posted'].includes(p.state))return {id,state:'submitted'};
 return {id,state:'published',externalUrl:facebookLink(p.post_link)};
}
).test(p)||p==='/permalink.php'&&u.searchParams.get('id')===PAGE&&/^[a-zA-Z0-9]+$/.test(u.searchParams.get('story_fbid')||''))return u.href;
 return null}catch{return null}
}
const clean=t=>String(t||'').replace(/\r\n/g,'\n').trim();
export async function reconcilePubler(id,env,job,attemptedAt,fetcher=fetch){
 if(!idOk(id)||!job||!Number.isFinite(Date.parse(attemptedAt)))throw new PublerError('temporary');
 const j=await request(env,'/job_status/'+id,{},fetcher);
 const result=j.data?.result??j.data??j;
 const status=result.status;
 // An uncertain/failed job is never automatically replayed.
 if(!['complete','completed'].includes(status))return {id,state:'submitted'};
 const failures=result.payload?.failures;
 if(failures==null||typeof failures!=='object'||Object.keys(failures).length)return {id,state:'submitted'};
 const since=new Date(Date.parse(attemptedAt)-60000).toISOString();
 const query=new URLSearchParams({state:'published_posted',from:since,to:new Date().toISOString(),page:'0'});
 query.append('account_ids[]',PUBLER_ACCOUNT);
 const posts=await request(env,'/posts?'+query,{},fetcher);
 if(!Array.isArray(posts.posts))return {id,state:'submitted'};
 const matches=posts.posts.filter(p=>p.account_id===PUBLER_ACCOUNT&&idOk(p.id)&&clean(p.text)===clean(job.text)&&facebookLink(p.post_link)&&Date.parse(p.scheduled_at)>=Date.parse(since));
 if(matches.length!==1)return {id,state:'submitted'};
 const p=await request(env,'/posts/'+matches[0].id,{},fetcher);
 const count=job.images?.length||1;
 if(p.id!==matches[0].id||p.account_id!==PUBLER_ACCOUNT||clean(p.text)!==clean(job.text)||!Array.isArray(p.media)||p.media.length!==count||!facebookLink(p.post_link)||!['published','published_posted','posted'].includes(p.state))return {id,state:'submitted'};
 return {id,state:'published',externalUrl:facebookLink(p.post_link)};
}
