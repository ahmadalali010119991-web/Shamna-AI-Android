// One-time read-only credentials and archive probe. Does not publish or expose secrets.
import {postgres} from './pg.mjs';
import {IDS,validImage,archiveMediaFetcher} from './facebook-delivery.mjs';
export async function probe(env){
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5});
 const q=(s,p=[])=>sql.unsafe(s,p);
 try{
  const c=await q("insert into midan_facebook.provider_probe(id) values(true) on conflict(id) do update set started_at=now() where midan_facebook.provider_probe.completed_at is null and midan_facebook.provider_probe.started_at<now()-interval '30 seconds' returning id");
  if(!c.length)return;
  const [sample]=await q("select job->'images'->>0 as url from midan_facebook.confirmed_news where (job->>'mediaRightsVerified')::boolean and jsonb_array_length(job->'images')>0 order by message_id desc limit 1");
  const check=async(fn)=>{try{return await fn()}catch{return {ok:false,status:0}}};
  const [w,b,m]=await Promise.all([
   check(async()=>{const r=await fetch("https://api.woopsocial.com/v1/social-accounts?projectId="+IDS.project,{headers:{Authorization:"Bearer "+env.WOOPSOCIAL_API_KEY},redirect:"manual",signal:AbortSignal.timeout(15000)});if(!r.ok)return {ok:false,status:r.status};const j=await r.json();const a=Array.isArray(j)?j:j.items||j.socialAccounts||j.data||[];return {ok:Array.isArray(a)&&a.some(x=>x.id===IDS.woop&&String(x.externalAccountId)===IDS.page&&x.platform==="FACEBOOK"),status:r.status}}),
   check(async()=>{const r=await fetch("https://api.buffer.com",{method:"POST",headers:{Authorization:"Bearer "+env.BUFFER_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({query:"query { channel(input:{id:"+JSON.stringify(IDS.buffer)+"}){id serviceId organizationId service type} }"}),redirect:"manual",signal:AbortSignal.timeout(15000)});if(!r.ok)return {ok:false,status:r.status};const j=await r.json(),x=j.data?.channel;return {ok:!j.errors&&x?.id===IDS.buffer&&String(x.serviceId)===IDS.page&&x.organizationId===IDS.org,status:r.status}}),
   check(async()=>{if(!validImage(sample?.url))return {ok:false,status:0};const r=await archiveMediaFetcher(env)(sample.url,{redirect:"manual",signal:AbortSignal.timeout(15000)});const mime=(r.headers.get("content-type")||"").split(";")[0];const good=r.ok&&["image/jpeg","image/png"].includes(mime);await r.body?.cancel();return {ok:good,status:r.status}})
  ]);
  await q("update midan_facebook.provider_probe set completed_at=now(),woop_ok=$1,buffer_ok=$2,media_ok=$3,woop_http=$4,buffer_http=$5,image_http=$6 where id",[w.ok,b.ok,m.ok,w.status,b.status,m.status]);
 }finally{await sql.end({timeout:2})}
}
