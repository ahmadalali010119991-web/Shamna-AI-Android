// One-time end-to-end media verification; no public post is created.
import {postgres} from './pg.mjs';
import {prepareMedia,archiveMediaFetcher,bufferMutation,DeliveryError} from './facebook-delivery.mjs';
export async function mediaProbe(env){
 if(env.FACEBOOK_MEDIA_PROBE!=='1')return;
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5});
 const q=(s,p=[])=>sql.unsafe(s,p);
 try{
  const c=await q("update midan_facebook.media_probe set state='running',started_at=now() where id and state='pending' returning id");
  if(!c.length){
   // A separately requested retry checks the renderer only, never creates a second draft.
   const retry=await q("update midan_facebook.media_probe set rates_http=-1 where id and state='draft_verified' and rates_http is null returning id");
   if(!retry.length)return;
   let status=0,mime=null;
   try{const r=await env.RATES_MEDIA.fetch(new Request('https://midan-card-preparation.internal/prepare-original-rate/fx',{signal:AbortSignal.timeout(26000)}));status=r.status;const x=(r.headers.get('content-type')||'').split(';')[0];mime=['image/png','application/json','text/html','text/plain'].includes(x)?x:null;await r.body?.cancel()}catch{}
   await q("update midan_facebook.media_probe set rates_http=$1,rates_mime=$2 where id and state='draft_verified' and rates_http=-1",[status,mime]);
   return;
  }
  const check=async(fn)=>{try{
    const r=await fn();const mime=(r.headers.get('content-type')||'').split(';')[0];
    const safe=['image/jpeg','image/png','application/json','text/html','text/plain'].includes(mime)?mime:null;
    await r.body?.cancel();return {status:r.status,mime:safe};
   }catch{return {status:0,mime:null}}};
  const cards=Promise.all([
   check(()=>env.RATES_MEDIA.fetch(new Request('https://midan-card-preparation.internal/prepare-original-rate/fx',{signal:AbortSignal.timeout(26000)}))),
   check(()=>env.ARCHIVE_MEDIA.fetch(new Request('https://archive.internal/media/awareness-original/1.png',{signal:AbortSignal.timeout(15000)})))
  ]);
  let state='failed',asset=null,draft=null,diagnostic='image_unavailable',submissionStarted=false;
  try{
   const [sample]=await q("select job->'images'->>0 as url from midan_facebook.confirmed_news where (job->>'mediaRightsVerified')::boolean and jsonb_array_length(job->'images')>0 order by message_id desc limit 1");
   const ids=await prepareMedia({images:[sample?.url]},'buffer',env,fetch,archiveMediaFetcher(env));
   if(ids.length!==1||!/^[a-f0-9]{24}$/.test(ids[0]))throw new DeliveryError('image_unavailable');
   asset=ids[0];await q("update midan_facebook.media_probe set asset_id=$1 where id and state='running'",[asset]);
   submissionStarted=true;
   const r=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:'Bearer '+env.BUFFER_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({query:bufferMutation({text:'اختبار تقني داخلي — مسودة غير مخصصة للنشر'},[asset],true)}),redirect:'manual',signal:AbortSignal.timeout(25000)});
   if(!r.ok){diagnostic='draft_http_'+r.status;state=[400,401,403,422,429].includes(r.status)?'failed':'unknown';await r.body?.cancel();}
   else{
    const j=await r.json(),p=j.data?.createPost?.post;
    if(p&&/^[a-f0-9]{24}$/.test(p.id)){draft=p.id;state=p.status==='draft'?'draft_verified':'unknown';diagnostic=p.status==='draft'?null:'unexpected_draft_status';}
    else{state=j.data?.createPost?.message?'failed':'unknown';diagnostic=state==='failed'?'draft_rejected':'draft_unverified';}
   }
  }catch(e){state=submissionStarted?'unknown':'failed';diagnostic=e instanceof DeliveryError?e.kind:'probe_transport_error'}
  const [rates,awareness]=await cards;
  await q("update midan_facebook.media_probe set state=$1,asset_id=coalesce($2,asset_id),draft_id=$3,diagnostic=$4,rates_http=$5,rates_mime=$6,awareness_http=$7,awareness_mime=$8,completed_at=now() where id and state='running'",[state,asset,draft,diagnostic,rates.status,rates.mime,awareness.status,awareness.mime]);
 }finally{await sql.end({timeout:2})}
}
