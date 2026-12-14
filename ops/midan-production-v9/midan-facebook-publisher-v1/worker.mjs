import {externalProviderPreflight} from './external-provider-preflight-v7.mjs';
import {isExternalProvider,ExternalError,createExternalDraft,verifyExternalDraft,submitExternalDraft,reconcileExternalDraft} from './external-draft-delivery-v8.mjs';
import {cleanNews,cleanArticle,showLink} from './publication-policy.mjs';
import {WorkerEntrypoint} from 'cloudflare:workers';
// Separate Cloudflare worker. No Telegram mutation; disabled by default.
import {postgres} from './pg.mjs';
import {probe,backupCredentials} from './provider-probe.mjs';
import {mediaProbe} from './media-probe.mjs';
import {facebookCaption} from './caption-policy.mjs';
import {requiresStudio,renderStudioCard,prepareStudioMedia,studioProbe,editorialText} from './studio-render.mjs';
import {route,prepareMedia,submit,reconcile,DeliveryError,archiveMediaFetcher,uploadProviderImage} from './facebook-delivery.mjs';
import {providerBudget,quotaProvider,primaryTransition} from './quota-policy.mjs';
import {availabilityForJob,uploadRouteReason} from './provider-resilience-v6.mjs';
import {probePostZen} from './postzen-delivery.mjs';
import {videoProvider,uploadVideo,submitVideo} from './video-delivery.mjs';
const providerAvailability=env=>({woop:Boolean(env.WOOPSOCIAL_API_KEY),buffer:Boolean(env.BUFFER_API_KEY),zernio:Boolean(env.ZERNIO_API_KEY),zernioPrimary:env.FACEBOOK_PRIMARY_PROVIDER==='zernio'});
const hasProvider=env=>{const a=providerAvailability(env);return Boolean(env.PUBLER_API_KEY)||(a.zernioPrimary?a.zernio:(a.woop||a.buffer||(env.FACEBOOK_PRIMARY_PROVIDER==='zernio_auto'&&a.zernio)))};
const db=env=>postgres(env.SENDER_DB.connectionString,{max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5});
const q=(sql,text,args=[])=>sql.unsafe(text,args);
function normalized(j){
 const tags=Array.isArray(j.hashtags)?j.hashtags.filter(x=>typeof x==='string'&&/^#[^\s#]{1,120}$/u.test(x)):[];
 const text=String(j.text||'').trim();return {...j,text:[text,[...new Set(tags)].filter(x=>!text.includes(x)).join(' ')].filter(Boolean).join('\n\n')};
}
function ready(j){
 if(j.hasVideo===true||/video|reel|mixed/i.test(String(j.mediaKind||'')))return 'manual_video';
 if(j.imageExpected===true&&(j.mediaRightsVerified!==true||!Number.isInteger(j.expectedCount)||j.expectedCount<1||j.images?.length!==j.expectedCount))return 'hold';
 return route(j);
}
function albumCanonical(value){
 if(Array.isArray(value))return '['+value.map(albumCanonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+albumCanonical(value[k])).join(',')+'}';
 return JSON.stringify(value);
}
function albumReceiptShape(a){
 return a&&a.v===1&&Array.isArray(a.images)&&a.images.length>30&&a.totalParts===Math.ceil(a.images.length/30)&&Array.isArray(a.receipts)&&a.receipts.length<=a.totalParts&&typeof a.baseText==='string'&&typeof a.sourceIdentity==='string'&&a.receipts.every((r,i)=>r.index===i+1&&r.count===Math.min(30,a.images.length-i*30)&&Array.isArray(r.mediaIds)&&r.mediaIds.length===r.count&&r.mediaIds.every(id=>typeof id==='string'&&/^[a-f0-9]{24}$/.test(id))&&typeof r.attempt==='string'&&Number.isFinite(Date.parse(r.sentAt))&&typeof r.externalUrl==='string'&&typeof r.providerId==='string')&&new Set(a.receipts.map(r=>r.externalUrl)).size===a.receipts.length&&new Set(a.receipts.map(r=>r.attempt)).size===a.receipts.length;
}
function albumPart(job,source,prior){
 const n=Array.isArray(job.images)?job.images.length:0;
 if(n<=30&&!prior)return {job,split:false};
 if(n<=30||!source||source.confirmed!==true||source.mediaRightsVerified!==true||!Array.isArray(source.images)||source.images.length!==n||albumCanonical(source.images)!==albumCanonical(job.images)||job.images.some(x=>typeof x!=='string'||!x)||(source.imageExpected===true&&source.expectedCount!==n))return {error:'album_source_changed'};
 const identity=albumCanonical(source);
 const a=prior||{v:1,images:[...job.images],sourceIdentity:identity,baseText:job.text,totalParts:Math.ceil(n/30),receipts:[]};
 if(!albumReceiptShape(a)||a.sourceIdentity!==identity||a.baseText!==job.text||albumCanonical(a.images)!==albumCanonical(job.images)||a.receipts.length>=a.totalParts)return {error:'album_source_changed'};
 const i=a.receipts.length;
 const images=a.images.slice(i*30,(i+1)*30);
 const part={...job,images,expectedCount:images.length,imageExpected:true,text:'الصور ('+(i+1)+' من '+a.totalParts+')\n\n'+a.baseText,albumProgress:a};
 delete part.publerMediaIds;
 return {job:part,split:true};
}
function albumFinish(row,receipt){
 const job=row.job,a=job?.albumProgress;
 if(!albumReceiptShape(a)||a.receipts.length>=a.totalParts||!receipt||receipt.state!=='published'||typeof receipt.externalUrl!=='string'||!receipt.externalUrl.startsWith('https://')||typeof row.attempt!=='string'||receipt.id!==row.provider_id||typeof row.provider_id!=='string'||!Number.isFinite(Date.parse(row.attempted_at)))return null;
 const i=a.receipts.length,images=a.images.slice(i*30,(i+1)*30),ids=job.publerMediaIds;
 if(albumCanonical(job.images)!==albumCanonical(images)||job.expectedCount!==images.length||job.text!=='الصور ('+(i+1)+' من '+a.totalParts+')\n\n'+a.baseText||!Array.isArray(ids)||ids.length!==images.length||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{24}$/.test(id))||a.receipts.some(r=>r.attempt===row.attempt||r.providerId===row.provider_id||r.externalUrl===receipt.externalUrl))return null;
 const receipts=[...a.receipts,{index:i+1,count:images.length,mediaIds:[...ids],attempt:row.attempt,sentAt:new Date(row.attempted_at).toISOString(),providerId:row.provider_id,externalUrl:receipt.externalUrl}];
 const complete=receipts.length===a.totalParts;
 const next={...job,images:[...a.images],expectedCount:a.images.length,imageExpected:true,text:a.baseText,albumProgress:{...a,receipts}};
 delete next.publerMediaIds;
 if(complete)next.publerMediaIds=receipts.flatMap(r=>r.mediaIds);
 return {state:complete?'published':'pending',job:next};
}
async function claim(sql,env,credentialReady=false,postzenReady=false,publerState='disabled',zernioOutage=false,backup={},audit=null){
 return sql.begin(async tx=>{
   await q(tx,"select pg_advisory_xact_lock(1343527822)");
   const [c]=await q(tx,"select * from midan_facebook.control where id");
   if(!c?.enabled)return null;
   // Expired sends are ambiguous. Never automatically resubmit.
   await q(tx,"update midan_facebook.outbox set state='unknown',diagnostic='expired_send_lease',updated_at=now() where state='sending' and lease_until<now()");
   await q(tx,"update midan_facebook.outbox set state='submitted',diagnostic='external_receipt_pending',next_check=now(),lease_until=null,updated_at=now() where state='unknown' and diagnostic='expired_send_lease' and provider in ('rizamo','publora') and provider_id is not null and job ? 'externalMediaIds' and external_url is null");
   // Expired preparation never reached the external post submission. Retry safely.
   await q(tx,"update midan_facebook.outbox set state='pending',diagnostic='preparation_retry',next_check=now()+interval '5 minutes',lease_until=null,updated_at=now() where provider in ('zernio','publer') and studio_attempts<12 and state='preparing' and lease_until<now() and provider_id is null and external_url is null");
   await q(tx,"update midan_facebook.outbox set state='pending',diagnostic='studio_retry',next_check=now()+interval '5 minutes',lease_until=null,updated_at=now() where state='preparing' and lease_until<now() and studio_attempts between 1 and 5 and provider_id is null and external_url is null");
   await q(tx,"update midan_facebook.outbox set state='hold',diagnostic='expired_preparation_lease',updated_at=now() where state='preparing' and lease_until<now()");
   await q(tx,"select midan_facebook.enqueue_regional_video_v1()");
   await q(tx,"select midan_facebook.enqueue_regional_video_groups_v1()");
   await q(tx,"insert into midan_facebook.outbox(message_id,job) select n.message_id,n.job from midan_facebook.delivery_items_v1 n where n.message_id>$1 and not exists(select 1 from midan_facebook.outbox o where o.message_id=n.message_id) order by n.message_id limit 100 on conflict(message_id) do nothing",[c.baseline_mid]);
   const [usage]=await q(tx,"select count(*) filter(where provider='zernio' and attempted_at>now()-interval '1 hour')::integer z_hour,count(*) filter(where provider='zernio' and attempted_at>now()-interval '24 hours')::integer z_day,count(*) filter(where attempted_at>now()-interval '24 hours' and not (coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue')))::integer daily,count(*) filter(where attempted_at>now()-interval '1 hour' and not (coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue')))::integer page_hour,count(*) filter(where state in ('preparing','sending'))::integer page_active,count(*) filter(where provider='publer' and attempted_at>now()-interval '24 hours' and not (coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue')))::integer publer_day,count(*) filter(where provider='publer')::integer publer_total,coalesce(bool_or(diagnostic in ('rate_limited','media_rate_limited') and greatest(updated_at+interval '60 minutes',next_check)>now()),false) page_cooling,count(*) filter(where provider='buffer' and attempted_at>now()-interval '30 days')::integer buffer,count(*) filter(where provider='buffer' and attempted_at>now()-interval '24 hours')::integer buffer_daily,count(*) filter(where provider='woop' and state in ('preparing','sending','submitted','published','unknown') and case when state='published' then greatest(attempted_at,updated_at) else attempted_at end>now()-interval '24 hours')::integer woop_day,coalesce(bool_or(provider='woop' and ((diagnostic='woop_daily_quota' and greatest(updated_at+interval '60 minutes',next_check)>now()) or (diagnostic='rate_limited' and updated_at>now()-interval '60 minutes'))),false) woop_cooling,coalesce(bool_or(provider='buffer' and diagnostic='rate_limited' and updated_at>now()-interval '60 minutes'),false) buffer_cooling,count(*) filter(where attempted_at>now()-interval '24 hours' and not (coalesce(job->>'priority','') IN ('urgent','critical','important','high') OR coalesce(job->>'kind','') IN ('rates','awareness')))::integer routine,count(*) filter(where attempted_at>now()-interval '1 minute' and not (coalesce(job->>'priority','') IN ('urgent','critical','important','high') OR coalesce(job->>'kind','') IN ('rates','awareness')))=0 as routine_gap,count(*) filter(where provider='postzen' and attempted_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')::integer postzen_month,coalesce(bool_or(provider='postzen' and ((diagnostic='provider_quota' and updated_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') or (diagnostic='rate_limited' and updated_at>now()-interval '60 minutes'))),false) postzen_cooling from midan_facebook.quota_outbox_v1");
   const [albumUsage]=await q(tx,"select count(*) filter(where sent_at>now()-interval '24 hours')::integer daily,count(*) filter(where sent_at>now()-interval '1 hour')::integer hourly,count(*) filter(where sent_at>now()-interval '24 hours' and routine)::integer routine,count(*) filter(where sent_at>now()-interval '1 minute' and routine)::integer recent_routine from (select (a.value->>'sentAt')::timestamptz sent_at,not (coalesce(o.job->>'priority','') in ('urgent','critical','important','high') or coalesce(o.job->>'kind','') in ('rates','awareness')) routine from midan_facebook.outbox o cross join lateral jsonb_array_elements(case when jsonb_typeof(o.job->'albumProgress'->'receipts')='array' then o.job->'albumProgress'->'receipts' else '[]'::jsonb end) a(value) where a.value->>'attempt' is distinct from o.attempt::text) s");
   usage.daily+=albumUsage.daily;usage.page_hour+=albumUsage.hourly;usage.publer_day+=albumUsage.daily;usage.routine+=albumUsage.routine;if(albumUsage.recent_routine)usage.routine_gap=false;
   if(usage.page_cooling!==false)return null;
   // A shared rate-limit signal stops every configured route; never compensate with another provider.
   if(env.FACEBOOK_POSTZEN_ENABLED==='1'&&env.POSTZEN_API_KEY&&usage.page_cooling)return null;
   const available=providerAvailability(env);
   // Activate the two-provider policy independently of optional keys.
   available.publerConfigured=true;
   available.zernioConfigured=available.zernio;
   available.woop=available.woop&&backup.woop===true;
   available.buffer=available.buffer&&backup.buffer===true;
   available.publerState=publerState;
   const externalReady=await q(tx,"select * from midan_facebook.external_ready_routes_v8()");
   available.rizamo=Boolean(env.RIZAMO_API_KEY)&&externalReady.some(x=>x.provider==='rizamo');
   available.publora=Boolean(env.PUBLORA_API_KEY)&&externalReady.some(x=>x.provider==='publora');
   available.zernioOutage=zernioOutage;
   available.postzen=postzenReady===true&&Boolean(env.POSTZEN_API_KEY)&&env.FACEBOOK_POSTZEN_ENABLED==='1';
   let legacyInflight=0;
   if(env.FACEBOOK_PRIMARY_PROVIDER==='zernio_auto'&&!c.zernio_primary_since){
     const [inflight]=await q(tx,"select count(*)::integer n from midan_facebook.outbox where provider<>'zernio' and state in ('preparing','sending','submitted','unknown')");
     legacyInflight=inflight.n;
   }
   const transition=primaryTransition({mode:env.FACEBOOK_PRIMARY_PROVIDER,activated:Boolean(c.zernio_primary_since),credentialReady,usage,legacyInflight,zernioConfigured:available.zernio});
   if(transition.activate)await q(tx,"update midan_facebook.control set zernio_primary_since=now() where id and zernio_primary_since is null");
   available.zernioPrimary=transition.primary;
   available.zernio=available.zernio===true&&credentialReady===true;
   // Drain sequentially without an artificial one-minute wait. The transaction lock
   // and active delivery guard prevent concurrent submissions; shared hour/day caps remain.
   let budget=providerBudget(usage,c.buffer_30d_limit,available);
   if(audit){audit.routes=['publer','zernio','rizamo','publora','woop','buffer','postzen'].filter(p=>budget[p]===true);audit.cooling=usage.page_cooling===true}
   if((transition.primary||available.publerConfigured)&&usage.page_active!==0)return null;
   if(!budget.woop&&!budget.buffer&&!budget.zernio&&!budget.postzen&&!budget.publer&&!budget.rizamo&&!budget.publora)return null;
   const allowRoutine=budget.zernio===true||budget.publer===true||budget.rizamo===true||budget.publora===true||budget.woop===true||budget.bufferRoutine===true||budget.postzen===true;
   const [r]=await q(tx,"select o.message_id,o.job,o.studio_attempts,o.attempt,o.diagnostic from midan_facebook.outbox o where (state='pending' or ($1::boolean and state='hold' and diagnostic='studio_image_required')) and next_check<=now() and o.external_url is null and o.provider_id is null and ($5::boolean or (not (o.job ? 'albumProgress') and case when jsonb_typeof(o.job->'images')='array' then jsonb_array_length(o.job->'images')<=30 else true end)) and ($3::boolean or o.attempt is null) and ($4::boolean or case when jsonb_typeof(o.job->'images')='array' then jsonb_array_length(o.job->'images')<=10 else true end) and ($2::boolean or (coalesce(job->>'priority','') IN ('urgent','critical','important','high') OR coalesce(job->>'kind','') IN ('rates','awareness'))) order by case when o.job->>'priority' in ('urgent','critical') then 0 when (coalesce(job->>'priority','') IN ('urgent','critical','important','high') OR coalesce(job->>'kind','') IN ('rates','awareness')) then 1 else 2 end,o.message_id for update skip locked limit 1",[env.STUDIO_ENABLED==='1',allowRoutine,Boolean(budget.woop||budget.buffer||budget.zernio||budget.publer||budget.rizamo||budget.publora),budget.album===true,budget.album===true]);
   if(!r)return null;
   let routeAvailable=available;
   {
    const [blocked]=await q(tx,"select midan_facebook.blocked_pre_submit_routes_v6($1::bigint) as providers",[r.message_id]);
    routeAvailable=availabilityForJob(available,blocked?.providers);
    budget=providerBudget(usage,c.buffer_30d_limit,routeAvailable);
    if(!budget.woop&&!budget.buffer&&!budget.zernio&&!budget.postzen&&!budget.publer&&!budget.rizamo&&!budget.publora){await q(tx,"update midan_facebook.outbox set next_check=now()+interval '1 minute' where message_id=$1",[r.message_id]);return {skip:true};}
   }
   const [fresh]=await q(tx,"select job from midan_facebook.delivery_items_v1 where message_id=$1",[r.message_id]);
   let job=normalized(fresh?.job||r.job);if(job.kind==='news'&&!job.albumProgress)job.text=cleanNews(job.text,true);
   const policy=fresh?ready(job):'hold';

   if(policy==='manual_video'&&job.hasVideo===true){
     const [authorized]=job.regionalVideo===true?[{source_key:job.sourceKey,rights:job.mediaRightsVerified===true?'true':'false'}]:await q(tx,"select source_key,approved_draft->>'mediaRightsVerified' rights from midan_dispatch.jobs where message_id=$1 and state='confirmed'",[r.message_id]);
     if(!authorized||! /^(?:private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$/.test(authorized.source_key||'')||authorized.rights!=='true'){
       await q(tx,"update midan_facebook.outbox set state='hold',diagnostic='video_source_not_approved',updated_at=now() where message_id=$1",[r.message_id]);
       return {skip:true};
     }
     const [identity]=await q(tx,"select midan_dispatch.facebook_delivery_video_source_v1($1::bigint) as item",[r.message_id]);
     const src=identity?.item;
     if(!src||(job.regionalVideo===true&&(src.regional!==true||src.sourceKey!==job.sourceKey||src.position!==job.videoPosition||src.sha256!==job.sourceSha256))||job.mediaRightsVerified!==true||job.confirmed!==true||!job.text?.trim()){
       await q(tx,"update midan_facebook.outbox set state='pending',diagnostic='video_source_not_ready',next_check=now()+interval '5 minutes',updated_at=now() where message_id=$1",[r.message_id]);
       return {skip:true};
     }
     const provider=videoProvider(usage,c.buffer_30d_limit,routeAvailable,{zernio:true,publer:true,woop:true,buffer:true},r.attempt===null);
     if(!provider){await q(tx,"update midan_facebook.outbox set next_check=now()+interval '1 minute' where message_id=$1",[r.message_id]);return {skip:true}}
     job={...job,sourceKey:src.sourceKey,videoSourceRevision:src.revision,images:[],imageExpected:false,expectedCount:0,text:cleanNews(src.originalCaption??facebookCaption(job).text,true)};
     if(r.job?.videoRegistry&&r.job?.videoQuotaReceipt){job.videoRegistry=r.job.videoRegistry;job.videoQuotaReceipt=r.job.videoQuotaReceipt}
     const attempt=crypto.randomUUID();
     await q(tx,"update midan_facebook.outbox set job=$1::text::jsonb,provider=$2,attempt=$3::uuid,attempted_at=now(),provider_id=null,external_url=null,checks=0,diagnostic=null,state='preparing',lease_until=now()+interval '10 minutes',updated_at=now(),studio_attempts=least(1000,studio_attempts+1) where message_id=$4",[JSON.stringify(job),provider,attempt,r.message_id]);
     return {messageId:r.message_id,job,provider,attempt,video:true,freshJob:fresh.job,source:src,studioAttempts:r.studio_attempts+1};
   }

   if(policy==='hold'||policy==='manual_video'){
      await q(tx,"update midan_facebook.outbox set state=$1,diagnostic=$2,updated_at=now() where message_id=$3",[policy,fresh?'policy':'withdrawn_or_unconfirmed',r.message_id]);
      return {skip:true}
   }
   const studio=requiresStudio(job);
   let regional=null,approvedTitle='';
   if(!Array.isArray(job.images)||!job.images.length){
     if(!studio||env.STUDIO_ENABLED!=='1'){
       await q(tx,"update midan_facebook.outbox set state='hold',diagnostic=$2,updated_at=now() where message_id=$1",[r.message_id,studio?'studio_image_required':'image_required']);
       return {skip:true};
     }
     if(r.studio_attempts>=6&&!['preparation_retry','media_retry','media_rate_limited'].includes(r.diagnostic)){ await q(tx,"update midan_facebook.outbox set state='hold',diagnostic='studio_retry_exhausted',updated_at=now() where message_id=$1",[r.message_id]);return {skip:true}}
     }
   let publicCaption=false;
   // All confirmed news, regardless of original media, retain the same approved heading.
   if(job.kind==='news'){
     const [t]=await q(tx,"select n.title,exists(select 1 from midan_dispatch.jobs j where j.message_id=n.message_id and j.source_key like 'private-source99:%' and j.state='confirmed') as private_item from midan_facebook.news_caption_input n where n.message_id=$1",[r.message_id]);
     publicCaption=t?.private_item===false;
     approvedTitle=t?.title||'';job.studioText=cleanNews(fresh.job.text,true);job.studioTitle=cleanNews(approvedTitle,true);
     if(job.hasVideo!==true&&job.images?.length){
      const [asset]=await q(tx,"select source_id,refs::text as refs,title from midan_facebook.regional_assets_v2 where message_id=$1",[r.message_id]);
      if(asset){
       const refs=JSON.parse(asset.refs||'null');
       const valid=env.STUDIO_ENABLED==='1'&&job.mediaRightsVerified===true&&job.studioTitle&&cleanNews(asset.title,true)===job.studioTitle&&Array.isArray(refs)&&refs.length===job.images.length;
       regional={source:asset.source_id,urls:valid?refs:job.images.map(()=>null),title:job.studioTitle,body:job.studioText.length<=5000?job.studioText:undefined,priority:fresh.job.priority||"normal"};
      }
     }
     if(t?.private_item)job.text=job.studioText;else if(!regional)job.text=normalized({...job,text:editorialText(job).caption}).text;
   }
   // Final Facebook-only text: Studio uses the unchanged studioText/title.
   job.text=regional?job.studioText:facebookCaption(job).text;if(job.kind==='news'&&!job.albumProgress)job.text=cleanNews(job.text,true);
   if(publicCaption&&!job.albumProgress)job.text=collapseRepeatedLead(job.text);
   const priority=['urgent','critical','important','high','عاجل','هام'].includes(String(job.priority||'').toLowerCase())||['rates','awareness'].includes(job.kind);
   const albumRequired=Boolean(r.job?.albumProgress)||(job.images?.length||0)>10;
   const photoBudget=typeof job.text==='string'&&job.text.length<=5000&&!albumRequired?budget:{...budget,rizamo:false,publora:false};
   const provider=albumRequired?(budget.album?'publer':null):quotaProvider(route(job,true),photoBudget,priority,r.attempt===null);
   if(!provider){if(routeAvailable!==available){await q(tx,"update midan_facebook.outbox set next_check=now()+interval '1 minute' where message_id=$1",[r.message_id]);return {skip:true}}return null;}
   const plan=albumPart(job,fresh.job,r.job?.albumProgress);
   if(plan.error){await q(tx,"update midan_facebook.outbox set state='hold',diagnostic=$2,updated_at=now() where message_id=$1",[r.message_id,plan.error]);return {skip:true}}
   if(plan.split&&provider!=='publer'){await q(tx,"update midan_facebook.outbox set next_check=now()+interval '5 minutes',diagnostic='requires_album_provider' where message_id=$1",[r.message_id]);return {skip:true}}
   job=plan.job;
   if(provider==='zernio'&&job.images?.length>10){await q(tx,"update midan_facebook.outbox set state='pending',diagnostic='requires_multi_image_provider',next_check=now()+interval '5 minutes' where message_id=$1",[r.message_id]);return {skip:true}}
   if(provider==='publer'||provider==='zernio'){
     const [same]=await q(tx,"select exists(select 1 from midan_facebook.outbox where message_id<>$1 and state in ('sending','submitted','unknown') and job->>'text'=$2) found",[r.message_id,job.text]);
     if(same?.found){await q(tx,"update midan_facebook.outbox set next_check=now()+interval '2 minutes',diagnostic='await_matching_receipt' where message_id=$1",[r.message_id]);return {skip:true}}
   }
   const attempt=crypto.randomUUID();
   await q(tx,"update midan_facebook.outbox set job=$1::text::jsonb,provider=$2,attempt=$3::uuid,attempted_at=now(),provider_id=null,external_url=null,checks=0,diagnostic=null,state='preparing',lease_until=now()+interval '10 minutes',updated_at=now(),studio_attempts=least(1000,studio_attempts+case when $5::boolean or $2 in ('zernio','publer') then 1 else 0 end) where message_id=$4",[JSON.stringify(job),provider,attempt,r.message_id,studio]);
   return {messageId:r.message_id,job,provider,attempt,studio,studioAttempts:Math.min(1000,r.studio_attempts+(studio||['zernio','publer'].includes(provider)?1:0)),freshJob:fresh.job,regional,approvedTitle}
 });
}
async function update(sql,r,state,diagnostic=null,receipt=null){
 await q(sql,"update midan_facebook.outbox set state=$1,diagnostic=$2,provider_id=coalesce($3,provider_id),external_url=coalesce($4,external_url),next_check=now()+case when $1='submitted' then interval '1 minute' else interval '5 minutes' end,updated_at=now(),lease_until=null where message_id=$5 and attempt=$6::uuid and state in ('preparing','sending','submitted') and external_url is null",[state,diagnostic,receipt?.id||null,receipt?.externalUrl||null,r.messageId,r.attempt]);
}
async function quotaDeferral(sql,r,fromState,receipt){
 const [v]=await q(sql,"update midan_facebook.outbox set state='pending',diagnostic='woop_daily_quota',job=jsonb_set(job,'{videoQuotaReceipt}',jsonb_build_object('provider','woop','id',coalesce($4,provider_id),'attempt',attempt::text,'at',now()),true),provider_id=null,next_check=now(),lease_until=null,updated_at=now() where message_id=$1 and attempt=$2::uuid and state=$3 and provider='woop' and external_url is null and job ? 'videoRegistry' returning message_id",[r.messageId,r.attempt,fromState,receipt?.id||null]);if(v)return;
 // A terminal negative receipt with no Facebook post permits deferred routing.
 // Keep the prior provider/id as evidence until the same row is atomically claimed again.
 await q(sql,"update midan_facebook.outbox set state='pending',diagnostic='woop_daily_quota',provider_id=coalesce($4,provider_id),next_check=now()+interval '60 minutes',lease_until=null,updated_at=now() where message_id=$1 and attempt=$2::uuid and state=$3 and provider='woop' and external_url is null",[r.messageId,r.attempt,fromState,receipt?.id||null]);
}
async function regionalImage(asset,env){
 if(!asset||!['alkhabour','nahermedia','euphrats-post'].includes(asset.source))return null;
 try{
 const res=await env.RATES_MEDIA.fetch(new Request('https://midan-card-preparation.internal/internal/studio/regional-photo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(asset),signal:AbortSignal.timeout(16000)}));
 if(res.ok&&res.headers.get('x-card-engine')==='regional-photo-v1'&&(!asset.cardRole||res.headers.get('x-card-role')===asset.cardRole)&&res.headers.get('content-type')==='image/jpeg'&&Number(res.headers.get('content-length'))<=4194304){
 const bytes=await res.arrayBuffer(),a=new Uint8Array(bytes);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 if(a.length>=1000&&a.length<=4194304&&a[0]===255&&a[1]===216&&a.at(-2)===255&&a.at(-1)===217&&hash===res.headers.get('x-card-sha256'))return {blob:new Blob([bytes],{type:'image/jpeg'}),name:'midan-photo.jpg',sha256:hash};
 }else await res.body?.cancel();
 }catch{}
 return null;
}
function backupJob(job){
 const title=job.studioTitle||job.studioText||job.text;
 const body=job.studioText||job.text||title;
 return {...job,images:[],imageExpected:false,expectedCount:0,studioTitle:title,studioText:body,text:body};
}
async function confirmedGalleryImage(job,i,env){
 const url=job.images[i],m=typeof url==='string'&&url.match(/^https:\/\/midan-archive\.midan-khabar\.workers\.dev\/media\/final-cards\/([a-f0-9]{64})\.jpg$/);
 if(!m||job.mediaRightsVerified!==true||job.kind!=='news'||job.images.length<2)return null;
 try{
  const res=await archiveMediaFetcher(env,job)(url,{signal:AbortSignal.timeout(8000)});
  const len=Number(res.headers.get('content-length'));
  if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='image/jpeg'||!Number.isInteger(len)||len<1000||len>4194304){await res.body?.cancel();return null}
  const bytes=new Uint8Array(len),reader=res.body.getReader();let n=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>len){await reader.cancel();return null}bytes.set(value,n);n+=value.length}}finally{reader.releaseLock()}
  if(n!==len||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return null;
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(sha256===m[1])return {blob:new Blob([bytes],{type:'image/jpeg'}),name:'midan-photo.jpg',sha256};
 }catch{}
 return null;
}
async function regionalMedia(r,env){
 const {job,provider,regional:a}=r;
 const start=(job.albumProgress?.receipts.length||0)*30;
 const urls=a.urls.slice(start,start+job.images.length);
 const isAlbum=a.urls.length>1||start>0;
 if(urls.length!==job.images.length||!urls.length)throw new DeliveryError('media_failed');
 const ids=[],seen=new Set(),indices=[];
 let backup;
 const stamp=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([r.messageId,provider,start,a])))),b=>b.toString(16).padStart(2,'0')).join('');
 let uploads=0;
 for(const [i,url] of urls.entries()){
  const cardRole=isAlbum?(start+i===0?'cover':'identity'):undefined;
  const key=(isAlbum?'regional-ready-album-gallery-v4-':'regional-ready-v2-')+stamp+'-'+i;
  const cache=provider==='publer'&&urls.length>3&&env.STUDIO_CACHE;
  let item=cache?await cache.get(key,'json'):null;
  if(!item||!/^[a-f0-9]{24}$/.test(item.id)||!/^[a-f0-9]{64}$/.test(item.hash)||(isAlbum&&item.cardRole!==cardRole)){
   if(cache&&uploads>=3)throw new DeliveryError('media_continue');
   let img=url?await regionalImage({source:a.source,title:cardRole==='identity'?'ميدان الخبر':a.title,body:cardRole==='identity'?undefined:a.body,priority:a.priority,url,cardRole},env):null;
   if(!img&&url&&isAlbum&&r.studioAttempts>=2)img=await confirmedGalleryImage(job,i,env);
   if(!img){
    if(isAlbum)throw new DeliveryError('media_failed');
    try{backup??=await renderStudioCard(backupJob(job),env);img=backup}
    catch{throw new DeliveryError('media_failed')}
   }
   if(!isAlbum&&!job.albumProgress&&seen.has(img.sha256))continue;
   item={id:await uploadProviderImage(img,provider,env),hash:img.sha256,cardRole};
   uploads++;
   if(cache)await cache.put(key,JSON.stringify(item),{expirationTtl:86400});
  }
  if(!isAlbum&&!job.albumProgress&&seen.has(item.hash))continue;
  ids.push(item.id);indices.push(i);seen.add(item.hash);
 }
 if(!ids.length||(isAlbum&&ids.length!==job.images.length))throw new DeliveryError('media_failed');
 if(indices.length!==job.images.length){
  job.regionalOriginalCount=job.images.length;
  job.regionalIndices=indices;
  job.images=indices.map(i=>job.images[i]);job.expectedCount=ids.length;
 }
 console.log(JSON.stringify({event:'regional_ready_v2',source:a.source,input:urls.length,output:ids.length,backup:!!backup}));
 return ids;
}
async function warmRegional(sql,env){
 if(env.STUDIO_ENABLED!=='1'||!env.STUDIO_CACHE)return;
 const rows=await q(sql,"select o.message_id,j.job,r.title from midan_facebook.outbox o join midan_facebook.regional_assets_v2 r using(message_id) join midan_facebook.confirmed_items j using(message_id) where o.state='pending' and o.provider_id is null and o.external_url is null and r.title<>'' and j.job->>'kind'='news' and j.job->>'hasVideo'='false' and j.job->>'mediaRightsVerified'='true' and jsonb_array_length(j.job->'images')>0 and o.created_at>now()-interval '24 hours' order by o.message_id limit 80");
 if(!rows.length)return;
 const row=rows[Math.floor(Date.now()/60000)%rows.length];
 const img=await renderStudioCard(backupJob({...row.job,studioTitle:row.title}),env);
 console.log(JSON.stringify({event:'regional_backup_ready',cached:img.cached}));
}

async function deferRouteFailure(sql,r,reason){if(!reason)return false;const [x]=await q(sql,"select midan_facebook.record_pre_submit_route_failure_v6($1::bigint,$2::uuid,$3::text,$4::text) as accepted",[r.messageId,r.attempt,r.provider,reason]);return x?.accepted===true;}
async function deliverVideo(sql,r,env){
 const retry=async(reason,minutes=2)=>q(sql,"update midan_facebook.outbox set state=case when studio_attempts>=6 and $1 in ('video_processor_http_422','video_invalid_metadata','video_source_changed','video_invalid_processor_output') then 'hold' else 'pending' end,diagnostic=case when studio_attempts>=6 and $1 in ('video_processor_http_422','video_invalid_metadata','video_source_changed','video_invalid_processor_output') then 'video_unrecoverable_skipped' else $1 end,next_check=now()+($2::integer*interval '1 minute'),lease_until=null,attempted_at=case when job ? 'videoQuotaReceipt' then attempted_at else null end,updated_at=now() where message_id=$3 and attempt=$4::uuid and state='preparing' and provider_id is null and external_url is null",[reason,minutes,r.messageId,r.attempt]);
 let meta,media,uploading=false;
 try{
  if(!env.SCHEDULED_MEDIA)throw Error('bridge unavailable');
  const res=await env.SCHEDULED_MEDIA.fetch(new Request('https://publisher.internal/internal/facebook-video-prepare/'+r.messageId,{method:'POST',signal:AbortSignal.timeout(380000)}));
  const len=Number(res.headers.get('content-length')),raw=res.headers.get('x-midan-video-metadata');
  if(res.status!==200||!res.body||res.headers.get('content-type')!=='video/mp4'||!Number.isSafeInteger(len)||len<64||len>(r.source.originalCaption?48:24)*1024*1024||!raw||raw.length>8192||! /^[A-Za-z0-9_-]+$/.test(raw)||res.headers.get('x-midan-source-revision')!==r.source.revision){let reason='video_preparation_retry';if(res.status!==200){try{const x=await res.json();if(typeof x.state==='string'&&/^[a-z0-9_]{1,55}$/.test(x.state))reason='video_'+x.state}catch{} }else await res.body?.cancel();await retry(reason,reason==='video_processor_pending'?1:reason==='video_processor_http_503'?2:5);return}
  meta=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));
  const o=meta.original,b=meta.branded,hex=/^[a-f0-9]{64}$/;
  if((r.source.originalCaption?(b?.layoutVersion!=="original-v1"||meta.outputSha256!==o?.sha256||len!==r.source.bytes||r.job.text!==cleanNews(r.source.originalCaption,true)):b?.layoutVersion!=="midan-adaptive-v4")||!hex.test(o?.sha256||'')||!hex.test(meta.outputSha256||'')||o.version!=='central-dhash7-v1'||!Number.isSafeInteger(o.durationMs)||o.durationMs<1||b?.originalSha256!==o.sha256||b?.sourceKey!==r.source.sourceKey||b?.bytes!==len||(r.source.group===true&&(b?.groupClips!==r.source.clips.length||JSON.stringify(o.groupClips)!==JSON.stringify(r.source.clips.map(c=>c.sha256))))){await res.body.cancel();await retry('video_invalid_metadata',5);return}
  const reader=res.body.getReader();const bytes=new Uint8Array(len);let n=0;
  try{for(;;){const x=await reader.read();if(x.done)break;if(n+x.value.length>len){await reader.cancel();throw Error('video size mismatch')}bytes.set(x.value,n);n+=x.value.length}}finally{reader.releaseLock()}
  if(n!==len)throw Error('video length mismatch');
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(digest!==meta.outputSha256)throw Error('video checksum mismatch');
  r.job.outputSha256=digest;
  uploading=true;media=await uploadVideo(r.job,{blob:new Blob([bytes],{type:'video/mp4'})},r.provider,env);
 }catch(e){if(uploading&&await deferRouteFailure(sql,r,uploadRouteReason(e)).catch(()=>false))return;const limited=e?.kind==='rate_limited';
 const kind=['temporary','image_unavailable','rejected','invalid_input','unconfigured'].includes(e?.kind)?e.kind:'error';
 const diagnostic=limited?'media_rate_limited':uploading?'video_upload_'+kind:'video_read_retry';
 const delay=Math.min(45,5*2**Math.max(0,Math.min(4,(r.studioAttempts||1)-4)));
 await retry(diagnostic,limited?Math.max(60,Math.ceil((e.retryAfter||0)/60)):delay);return}
 let claimed=false;
 try{
  claimed=await sql.begin(async tx=>{
   await q(tx,"select pg_advisory_xact_lock(1343527822)");
   const [row]=await q(tx,"select o.job,midan_dispatch.facebook_delivery_video_source_v1(o.message_id) as src from midan_facebook.outbox o where o.message_id=$1 and o.attempt=$2::uuid and o.state='preparing' and o.lease_until>now() and exists(select 1 from midan_facebook.control where id and enabled) and exists(select 1 from midan_facebook.delivery_items_v1 where message_id=$1 and job=$3::text::jsonb) for update",[r.messageId,r.attempt,JSON.stringify(r.freshJob)]);
   if(!row?.src||row.src.originalCaption!==r.source.originalCaption||row.src.sourceKey!==r.source.sourceKey||row.src.revision!==r.source.revision)return false;
   const o=meta.original;
   const [reg]=await q(tx,"select midan_facebook.reserve_video_delivery_v2($1,$2::integer,$3,$4::bigint,$5,case when $6::text is null then null else array(select jsonb_array_elements_text($6::text::jsonb)) end) as decision",[r.source.sourceKey,r.source.position||1,o.sha256,o.durationMs,o.version,o.frames===null?null:JSON.stringify(o.frames)]);
   const knownRetry=reg?.decision==='existing_reserved'&&row.job?.videoQuotaReceipt&&row.job?.videoRegistry?.sourceKey===r.source.sourceKey&&row.job?.videoRegistry?.sha256===o.sha256&&Number(row.job?.videoRegistry?.position||1)===(r.source.position||1);
   if(reg?.decision!=='reserved'&&!knownRetry){await q(tx,"update midan_facebook.outbox set state='hold',diagnostic=$1,lease_until=null,updated_at=now() where message_id=$2 and attempt=$3::uuid and state='preparing'",['video_'+String(reg?.decision||'registry_error'),r.messageId,r.attempt]);return false;}
   r.job.videoRegistry={sourceKey:r.source.sourceKey,sha256:o.sha256,position:r.source.position||1};
   if(r.provider==='publer')r.job.publerMediaIds=[media.id];
   const sent=await q(tx,"update midan_facebook.outbox set state='sending',job=$1::text::jsonb,attempted_at=now(),lease_until=now()+interval '5 minutes',updated_at=now() where message_id=$2 and attempt=$3::uuid and state='preparing' returning message_id",[JSON.stringify(r.job),r.messageId,r.attempt]);
   if(!sent.length)throw Error('video claim changed');return true;
  });
 }catch(e){const code=typeof e?.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?e.code.toLowerCase():'runtime';console.log(JSON.stringify({job:'video_registry_retry',code}));await retry('video_registry_retry_'+code,5);return}
 if(!claimed){await update(sql,r,'hold','video_source_changed_or_duplicate');return;}
 let receipt;
 try{receipt=await submitVideo(r.job,media,r.provider,env,r.attempt)}
 catch(e){
  if(e?.kind==='rate_limited'){await q(sql,"update midan_facebook.outbox set state='unknown',diagnostic='rate_limited',next_check=now()+($1::integer*interval '1 second'),lease_until=null,updated_at=now() where message_id=$2 and attempt=$3::uuid and state='sending'",[Math.max(3600,Math.ceil(e.retryAfter||0)),r.messageId,r.attempt]);}
  else await update(sql,r,'unknown','video_submission_uncertain');
  return;
 }
 if(receipt.quotaDenied){await quotaDeferral(sql,r,'sending',receipt);return}
 if(receipt.state==='published'&&receipt.id&&receipt.externalUrl)await update(sql,r,'published',null,receipt);
 else await update(sql,r,'submitted',null,{id:receipt.id});
}

async function deliver(sql,r,env){
 if(r.video===true)return deliverVideo(sql,r,env);
 const external=isExternalProvider(r.provider);
 const scope=external?{provider:r.provider,attempt:r.attempt,messageId:r.messageId,mediaSequence:0,draftId:null}:null;
 if(external)env=Object.assign(Object.create(env),{MIDAN_EXTERNAL_CONTEXT_V8:scope});
 const registerDraft=async id=>{scope.draftId=id;const [owned]=await q(sql,"select midan_facebook.register_external_draft_v8($1::bigint,$2::uuid,$3::text,$4::text) as accepted",[r.messageId,r.attempt,r.provider,id]);if(owned?.accepted!==true)throw new ExternalError('draft_unverified')};
 let ids;
 try{
   if(r.provider==='publora')await registerDraft(await createExternalDraft(r.provider,r.job,[],env));
   ids=r.regional?await regionalMedia(r,env):r.studio?await prepareStudioMedia(r.job,r.provider,env):await prepareMedia(r.job,r.provider,env,fetch,archiveMediaFetcher(env,r.job));
   if(external){if(!Array.isArray(ids)||ids.length!==(r.studio?1:r.job.images.length)||!ids.length)throw new ExternalError('invalid_input');if(r.provider==='rizamo')await registerDraft(await createExternalDraft(r.provider,r.job,ids,env));await verifyExternalDraft(r.provider,scope.draftId,r.job,ids,env);r.job.externalMediaIds=ids;}
 }catch(e){
   if(external&&e?.kind==='rate_limited'){await q(sql,"update midan_facebook.outbox set state='pending',diagnostic='media_rate_limited',next_check=now()+($1::integer*interval '1 second'),lease_until=null,updated_at=now() where message_id=$2 and attempt=$3::uuid and state='preparing' and provider_id is null and external_url is null",[Math.max(3600,Math.ceil(e.retryAfter||0)),r.messageId,r.attempt]);return}
   if(external&&scope.draftId){await update(sql,r,'hold','external_draft_requires_reconciliation');return;}
   if(await deferRouteFailure(sql,r,e?.routePreparationFailure||(external?uploadRouteReason(e):null)).catch(()=>false))return;
   const reason=e instanceof DeliveryError?e.kind:'media_failed';
   if(r.studioAttempts<12&&['zernio','publer'].includes(r.provider)&&(['temporary','media_failed','rate_limited','media_continue'].includes(reason)||(r.provider==='publer'&&reason==='image_unavailable'))){
     const delay=reason==='rate_limited'?Math.max(60,Math.ceil((e.retryAfter||0)/60)):reason==='media_continue'?1:([2,5,15,30][r.studioAttempts-1]||60);
     await q(sql,"update midan_facebook.outbox set state='pending',diagnostic=$1,next_check=now()+($2::integer*interval '1 minute'),lease_until=null,updated_at=now() where message_id=$3 and attempt=$4::uuid and state='preparing' and provider_id is null and external_url is null",[reason==='rate_limited'?'media_rate_limited':reason==='media_continue'?'media_continue':'media_retry',delay,r.messageId,r.attempt]);
   }else if(r.studio&&r.studioAttempts<6&&!['studio_input','studio_text_overflow','rate_limited','provider_quota','unconfigured'].includes(reason)){
     const delay=[2,5,15,30,60][r.studioAttempts-1]||60;
     await q(sql,"update midan_facebook.outbox set state='pending',diagnostic=$1,next_check=now()+($2::integer*interval '1 minute'),lease_until=null,updated_at=now() where message_id=$3 and attempt=$4::uuid and state='preparing'",[reason,delay,r.messageId,r.attempt]);
   }else await update(sql,r,'hold',reason);
   return
 }
 if(!Array.isArray(ids)||ids.length===0||ids.length!==(r.studio?1:r.job.images.length)){await update(sql,r,'hold','image_required');return}
 // Publication intent persisted before external call.
 const claimed=await q(sql,"update midan_facebook.outbox set state='sending',lease_until=now()+interval '5 minutes',updated_at=now(),attempted_at=case when provider in ('publer','rizamo','publora') then now() else attempted_at end,provider_id=case when provider in ('rizamo','publora') then $8::text else provider_id end,job=case when provider='publer' and (job ? 'albumProgress' or (jsonb_typeof(job->'images')='array' and jsonb_array_length(job->'images')>1)) then jsonb_set($7::text::jsonb,'{publerMediaIds}',$6::text::jsonb,true) else $7::text::jsonb end where message_id=$1 and attempt=$2::uuid and state='preparing' and lease_until>now() and exists(select 1 from midan_facebook.control where id and enabled) and exists(select 1 from midan_facebook.confirmed_items where message_id=$1 and job=$3::text::jsonb) and (not $4::boolean or coalesce((select title from midan_facebook.news_caption_input where message_id=$1),'')=$5::text) returning message_id",[r.messageId,r.attempt,JSON.stringify(r.freshJob),r.job.kind==='news',r.approvedTitle,JSON.stringify(ids),JSON.stringify(r.job),scope?.draftId||null]);
 if(!claimed.length){await update(sql,r,'hold','withdrawn_or_changed');return;}
 let receipt;
 try{receipt=external?await submitExternalDraft(r.provider,scope.draftId,r.job,ids,env,r.attempt):await submit(r.job,r.provider,ids,env,fetch,r.attempt)}catch(e){
   if(external){const limited=e?.kind==='rate_limited';await q(sql,"update midan_facebook.outbox set state='submitted',diagnostic=$1,next_check=now()+($2::integer*interval '1 second'),lease_until=null,updated_at=now() where message_id=$3 and attempt=$4::uuid and state='sending' and provider_id=$5 and external_url is null",[limited?'rate_limited':'external_receipt_pending',limited?Math.max(3600,Math.ceil(e.retryAfter||0)):60,r.messageId,r.attempt,scope.draftId]);return;}
   // Do not switch providers after rejection or ambiguous delivery.
   const k=e instanceof DeliveryError?e.kind:'unknown';
   if(['zernio','publer'].includes(r.provider)&&k==='rate_limited'){
     // Preserve the provider cooldown; do not replay a submission automatically.
     const delay=Math.max(3600,Math.ceil(e.retryAfter||0));
     await q(sql,"update midan_facebook.outbox set state='hold',diagnostic='rate_limited',next_check=now()+($1::double precision*interval '1 second'),updated_at=now(),lease_until=null where message_id=$2 and attempt=$3::uuid and state='sending'",[delay,r.messageId,r.attempt]);
   }else await update(sql,r,k==='unknown'?'unknown':'hold',k);
   return;
 }
 if(receipt.quotaDenied){await quotaDeferral(sql,r,'sending',receipt);return}
 await update(sql,r,receipt.state,null,receipt);
}
async function poll(sql,env){
 const rows=await q(sql,"select message_id,provider,provider_id,attempt,checks,job,attempted_at from midan_facebook.outbox where state='submitted' and provider_id is not null and next_check<=now() and (checks<3 or ((provider in ('zernio','publer','rizamo','publora') or job ? 'videoRegistry') and checks<96)) order by next_check limit 3");
 for(const r of rows){
   const reserved=await q(sql,"update midan_facebook.outbox set checks=least(checks+1,1000),next_check=now()+case when checks=0 then interval '2 minutes' when checks<3 then interval '5 minutes' when checks<16 then interval '15 minutes' when checks<48 then interval '1 hour' else interval '4 hours' end where message_id=$1 and state='submitted' and checks=$2 and next_check<=now() and attempt=$3::uuid and provider_id=$4 returning checks",[r.message_id,r.checks,r.attempt,r.provider_id]);
   if(!reserved.length)continue;
   try{const observe=r.provider==='publer'?async(status,payload)=>{const [x]=await q(sql,"select midan_facebook.observe_publer_receipt_v6($1::bigint,$2::uuid,$3::text,$4::text,$5::text::jsonb) as accepted",[r.message_id,r.attempt,r.provider_id,status,payload===null?null:JSON.stringify(payload)]);if(x?.accepted!==true)throw Error('receipt_owner_changed')}:null;
    const p=isExternalProvider(r.provider)?await reconcileExternalDraft(r.provider,r.provider_id,env,r.job):await reconcile(r.provider,r.provider_id,env,fetch,r.job,r.attempted_at,observe);
    if(p.quotaDenied){await quotaDeferral(sql,{messageId:r.message_id,attempt:r.attempt},'submitted',p);continue}
    if((r.provider==='publer'||isExternalProvider(r.provider))&&p.state==='published'){
     if(!p.externalUrl)continue;
     await sql.begin(async tx=>{
       await q(tx,"select pg_advisory_xact_lock(1343527822)");
       const [other]=await q(tx,"select exists(select 1 from midan_facebook.outbox o where (o.message_id<>$1 and o.state='published' and o.external_url=$2) or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(o.job->'albumProgress'->'receipts')='array' then o.job->'albumProgress'->'receipts' else '[]'::jsonb end) a(value) where a.value->>'externalUrl'=$2)) found",[r.message_id,p.externalUrl]);
       if(other?.found){await q(tx,"update midan_facebook.outbox set diagnostic='receipt_conflict',updated_at=now() where message_id=$1 and attempt=$2::uuid and state='submitted'",[r.message_id,r.attempt]);return}
       if(r.job?.albumProgress){
        const completed=albumFinish(r,p);
        if(!completed){await q(tx,"update midan_facebook.outbox set diagnostic='album_receipt_conflict',updated_at=now() where message_id=$1 and attempt=$2::uuid and state='submitted'",[r.message_id,r.attempt]);return}
        if(completed.state==='pending'){
          await q(tx,"update midan_facebook.outbox set job=$3::text::jsonb,state='pending',diagnostic='album_next_part',provider_id=null,external_url=null,attempt=null,attempted_at=null,lease_until=null,checks=0,studio_attempts=0,next_check=now(),updated_at=now() where message_id=$1 and attempt=$2::uuid and state='submitted'",[r.message_id,r.attempt,JSON.stringify(completed.job)]);
        }else{
          await q(tx,"update midan_facebook.outbox set job=$3::text::jsonb,state='published',diagnostic=null,external_url=$4,lease_until=null,next_check=now()+interval '5 minutes',updated_at=now() where message_id=$1 and attempt=$2::uuid and state='submitted'",[r.message_id,r.attempt,JSON.stringify(completed.job),p.externalUrl]);
        }
        return;
       }
       await update(tx,{messageId:r.message_id,attempt:r.attempt},p.state,null,p);
     });
    }else if(p.state!=='submitted')await update(sql,{messageId:r.message_id,attempt:r.attempt},p.state,null,p);
   }catch(e){
    // A read failure never re-submits; respect a documented provider retry window.
    if(['publer','zernio','rizamo','publora'].includes(r.provider)&&(e instanceof DeliveryError||e instanceof ExternalError)&&e.kind==='rate_limited'){
     await q(sql,"update midan_facebook.outbox set diagnostic='rate_limited',next_check=greatest(next_check,now()+($1::double precision*interval '1 second')),updated_at=now() where message_id=$2 and attempt=$3::uuid and state='submitted'",[Math.max(3600,Math.ceil(e.retryAfter||0)),r.message_id,r.attempt]);
    }
   }
 }
}
// Read-only credential check from the actual Worker; never exposes the secret or publishes.
// Verify independent Publer credentials against the exact connected workspace/page.
async function publerCredentialProbe(env){
 if(!env.PUBLER_API_KEY||!env.STUDIO_CACHE)return;
 const key='midan-publer-credential-probe-v1';
 if(await env.STUDIO_CACHE.get(key))return;
 let result={ok:false,status:0,reason:'unavailable'};
 try{
  const headers={Authorization:'Bearer-API '+env.PUBLER_API_KEY,Accept:'application/json'};
  const w=await fetch('https://app.publer.com/api/v1/workspaces',{headers,redirect:'manual',signal:AbortSignal.timeout(8000)});
  result.status=w.status;
  if(!w.ok){result.reason='workspace_http_'+w.status}
  else{
   const j=await w.json();
   const rows=Array.isArray(j)?j:j.workspaces;
   const matching=Array.isArray(rows)?rows.filter(x=>x.name==='Midan Al-Khabar | ميدان الخبر'&&/^[a-f0-9]{24}$/.test(x.id||'')):[];
   if(matching.length!==1){result.reason='workspace_not_verified'}
   else{
    const id=matching[0].id;
    const a=await fetch('https://app.publer.com/api/v1/accounts',{headers:{...headers,'Publer-Workspace-Id':id},redirect:'manual',signal:AbortSignal.timeout(8000)});
    result.status=a.status;
    if(!a.ok){result.reason='account_http_'+a.status}
    else{const v=await a.json();const accounts=Array.isArray(v)?v:v.accounts;const found=Array.isArray(accounts)&&accounts.some(x=>x.id==='6b1d8446973f13beaf7ff4ef'&&x.provider==='facebook'&&x.name==='ميدان الخبر'&&(!x.status||x.status==='active'));result={ok:found,status:a.status,reason:found?'verified':'account_not_verified',...(found?{workspaceId:id}:{})}}
   }
  }
 }catch{}
 await env.STUDIO_CACHE.put(key,JSON.stringify({...result,checkedAt:new Date().toISOString()}),{expirationTtl:result.ok?3600:300});
}
async function publerMediaPreflight(env){
 if(!env.PUBLER_API_KEY||!env.STUDIO_CACHE)return;
 const key='midan-publer-media-preflight-v3';
 if(await env.STUDIO_CACHE.get(key))return;
 const cred=JSON.parse(await env.STUDIO_CACHE.get('midan-publer-credential-probe-v1')||'null');
 if(cred?.ok!==true||cred.workspaceId!=='6b1d841bbe430fb0b08e0083')return;
 let ok=false,reason='temporary',retryAfter=0,status=null,category=null;
 try{
  const raw=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAAA1UlEQVR42u3BMQEAAADCoPVP7WULo'+'A'.repeat(253)+'CAGwEtAAGey8LtAAAAAElFTkSuQmCC'),c=>c.charCodeAt(0));
  const id=await uploadProviderImage({blob:new Blob([raw],{type:'image/png'}),name:'midan-preflight.png'},'publer',env);
  ok=/^[a-f0-9]{24}$/.test(id);reason=ok?'verified':'invalid_media_receipt';
 }catch(e){reason=e instanceof DeliveryError?e.kind:'temporary';retryAfter=reason==='rate_limited'?Math.ceil(e.retryAfter||0):0;status=e instanceof DeliveryError?e.status:null;category=e instanceof DeliveryError?e.category:null}
 await env.STUDIO_CACHE.put(key,JSON.stringify({ok,reason,status,category,checkedAt:new Date().toISOString()}),{expirationTtl:ok?86400:Math.max(900,retryAfter)});
}
async function publerRouteState(env){
 if(!env.PUBLER_API_KEY)return 'disabled';
 if(!env.STUDIO_CACHE)return 'blocked';
 try{
  const p=JSON.parse(await env.STUDIO_CACHE.get('midan-publer-credential-probe-v1')||'null');
  const age=Date.now()-Date.parse(p?.checkedAt);
  if(!p||!Number.isFinite(age)||age<0||age>=(p.ok?3600000:300000))return 'blocked';
  if(p.ok===true&&p.status===200&&p.workspaceId==='6b1d841bbe430fb0b08e0083'){
   const m=JSON.parse(await env.STUDIO_CACHE.get('midan-publer-media-preflight-v3')||'null');
   const mediaAge=Date.now()-Date.parse(m?.checkedAt);
   if(m?.ok===true&&mediaAge>=0&&mediaAge<86400000)return 'ready';
   if(!m)return 'initial_unready';
   if(m.reason==='rejected'&&[400,413,415,422].includes(m.status)&&!['policy_or_quota','permission','plan'].includes(m.category))return 'initial_unready';
   return 'blocked';
  }
  return p.status===0||(p.status>=500&&p.status<600)?'unavailable':'blocked';
 }catch{return 'blocked'}
}
async function zernioVerifiedOutage(env){
 try{const p=JSON.parse(await env.STUDIO_CACHE.get('midan-zernio-credential-probe-v1')||'null');const age=Date.now()-Date.parse(p?.checkedAt);return p?.ok===false&&age>=0&&age<3600000&&(p.status===0||(p.status>=500&&p.status<600))}catch{return false}
}
async function zernioCredentialProbe(env){
 if(!env.ZERNIO_API_KEY||!env.STUDIO_CACHE)return;
 const key='midan-zernio-credential-probe-v1';
 if(await env.STUDIO_CACHE.get(key))return;
 let status=0,ok=false;
 try{
  const r=await fetch('https://zernio.com/api/v1/accounts',{headers:{Authorization:'Bearer '+env.ZERNIO_API_KEY},redirect:'manual',signal:AbortSignal.timeout(8000)});
  status=r.status;
  if(r.ok){const j=await r.json();ok=Array.isArray(j.accounts)&&j.accounts.some(x=>(x._id||x.id)==='6b1cb687795da8962686ed95'&&x.platform==='facebook')}
 }catch{}
 await env.STUDIO_CACHE.put(key,JSON.stringify({ok,status,checkedAt:new Date().toISOString()}),{expirationTtl:ok||status===429?3600:300});
}
// A synthetic image only; never create a social post. Reuse the production upload adapter.
async function zernioMediaPreflight(env){
 if(env.FACEBOOK_PRIMARY_PROVIDER!=='zernio_auto'||!env.STUDIO_CACHE||!env.ZERNIO_API_KEY)return;
 const key='midan-zernio-media-preflight-v1';
 const prior=await env.STUDIO_CACHE.get(key);
 if(prior)return;
 let ok=false,reason='unknown';
 try{
  const raw=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGNUcEhgIAUwkaR6VMOohiGlAQB+bgDgFmtm7QAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
  const blob=new Blob([raw],{type:'image/png'});
  const url=await uploadProviderImage({blob,name:'midan-preflight.png'},'zernio',env);
  const response=await fetch(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(8000)});
  const uploaded=await response.arrayBuffer();
  ok=response.ok&&response.headers.get('content-type')?.split(';')[0]==='image/png'&&uploaded.byteLength===raw.length&&new Uint8Array(uploaded).every((v,i)=>v===raw[i]);
  reason=ok?'verified':'media_readback_mismatch';
 }catch(e){reason=e instanceof DeliveryError?e.kind:'temporary'}
 await env.STUDIO_CACHE.put(key,JSON.stringify({ok,reason,checkedAt:new Date().toISOString()}),{expirationTtl:ok?86400:900});
}
async function zernioReady(env){
 if(env.FACEBOOK_PRIMARY_PROVIDER!=='zernio_auto'||!env.STUDIO_CACHE)return false;
 try{const p=JSON.parse(await env.STUDIO_CACHE.get('midan-zernio-credential-probe-v1')||'null');const age=Date.now()-Date.parse(p?.checkedAt);const m=JSON.parse(await env.STUDIO_CACHE.get('midan-zernio-media-preflight-v1')||'null');const mediaAge=Date.now()-Date.parse(m?.checkedAt);return p?.ok===true&&p.status===200&&age>=0&&age<3600000&&m?.ok===true&&mediaAge>=0&&mediaAge<86400000}catch{return false}
}
// Bounded approved-media transfer. No public archive route or publication.
async function postzenTransfer(sql,env,key){
 const kv=env.STUDIO_CACHE;
 if(!kv)return;
 const k=key.match(/^midan-(postzen|publora)-transfer-([1-9]\d{0,14})-([0-9])$/);
 if(!k)return;
 const provider=k[1],messageId=Number(k[2]),index=Number(k[3]),resultKey='midan-'+provider+'-result-'+k[2]+'-'+k[3];
 if(!Number.isSafeInteger(messageId))return;
 const raw=await kv.get(key);
 if(!raw||await kv.get(resultKey))return;
 let result={ok:false,reason:'invalid_transfer'};
 try{
  const t=JSON.parse(raw);
  if(t.messageId!==messageId||t.index!==index||t.type!=='image/jpeg'||typeof t.source!=='string')throw new Error('invalid_transfer');
  const source=new URL(t.source),put=new URL(t.uploadUrl),pub=new URL(t.publicUrl);
  const match=source.pathname.match(/^\/media\/final-cards\/([a-f0-9]{64})\.jpg$/);
  if(source.origin!=='https://midan-archive.midan-khabar.workers.dev'||!match||source.search||source.hash||source.username||source.password)throw new Error('invalid_source');
  if(put.username||put.password||!put.search||put.hash||pub.username||pub.password||pub.hash)throw new Error('invalid_destination');
  if(provider==='postzen'){
   if(put.origin!=='https://postzen-media.ee203b2a7d321a85194930c88a2517da.r2.cloudflarestorage.com'||pub.origin!=='https://media.postzen.dev')throw new Error('invalid_destination');
  }else{
   if(put.origin!=='https://publora-prod-media.s3.us-east-1.amazonaws.com'||pub.origin!=='https://media.publora.com'||put.pathname!==pub.pathname||pub.search||!/^\/images\/\d+-midan-\d+-\d\.jpg$/.test(put.pathname)||!put.pathname.endsWith('-midan-'+messageId+'-'+index+'.jpg')||!put.searchParams.get('X-Amz-Signature'))throw new Error('invalid_destination');
  }
  const [row]=await q(sql,"select n.job from midan_facebook.confirmed_items n join midan_facebook.outbox o using(message_id) where n.message_id=$1 and o.state='pending'",[messageId]);
  const j=row?.job;
  if(!j||j.confirmed!==true||j.mediaRightsVerified!==true||j.hasVideo===true||!Array.isArray(j.images)||j.images.length<1||j.images.length>10||j.images[index]!==t.source||(j.imageExpected===true&&j.expectedCount!==j.images.length))throw new Error('not_approved');
  const res=await archiveMediaFetcher(env,j)(t.source,{signal:AbortSignal.timeout(10000)});
  if(!res.ok||res.headers.get('content-type')?.split(';')[0]!=='image/jpeg'||!res.body)throw new Error('source_media_unavailable');
  const reader=res.body.getReader(),parts=[];let size=0;
  try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>10485760){await reader.cancel();throw new Error('media_size')}parts.push(x.value)}}finally{reader.releaseLock()}
  const blob=new Blob(parts,{type:'image/jpeg'});
  const bytes=new Uint8Array(await blob.arrayBuffer());
  if(size<100||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw new Error('invalid_jpeg');
  const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
  const sha=await digest(bytes);
  if(sha!==match[1])throw new Error('source_digest_mismatch');
  const sent=await fetch(put.href,{method:'PUT',headers:{'Content-Type':'image/jpeg'},body:blob,redirect:'manual',signal:AbortSignal.timeout(15000)});
  if(!sent.ok)throw new Error('upload_http_'+sent.status);
  if(provider==='publora'){
   // Publora completes and validates reserved media in its own API after the signed PUT.
   result={ok:true,reason:'uploaded_pending_provider_validation',bytes:size,sha};
  }else{
  const read=await fetch(pub.href,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(10000)});
  if(!read.ok||read.headers.get('content-type')?.split(';')[0]!=='image/jpeg'||Number(read.headers.get('content-length'))!==size)throw new Error('readback_mismatch');
  if(await digest(await read.arrayBuffer())!==sha)throw new Error('readback_digest_mismatch');
  result={ok:true,reason:'verified',publicUrl:pub.href,bytes:size,sha};
  }
 }catch(e){const allowed=/^(invalid_transfer|invalid_source|invalid_destination|not_approved|source_media_unavailable|media_size|invalid_jpeg|source_digest_mismatch|upload_http_\d{3}|readback_mismatch|readback_digest_mismatch)$/;result={ok:false,reason:allowed.test(e?.message||'')?e.message:'transfer_error'}}
 await kv.put(resultKey,JSON.stringify({...result,checkedAt:new Date().toISOString()}),{expirationTtl:3600});
 await kv.delete(key);
}
async function postzenTransferBatch(sql,env){
 if(!env.STUDIO_CACHE)return;
 const start=Date.now();
 const batch=await env.STUDIO_CACHE.list({prefix:'midan-publora-transfer-',limit:20});
 const legacy=await env.STUDIO_CACHE.list({prefix:'midan-postzen-transfer-',limit:20});
 batch.keys.push(...legacy.keys);
 let count=0;
 for(const k of batch.keys){if(count>=3||Date.now()-start>12000)break;if(!/^midan-(postzen|publora)-transfer-[1-9]\d{0,14}-[0-9]$/.test(k.name))continue;await postzenTransfer(sql,env,k.name);count++}
}
async function postzenCredentialReady(env){
 if(env.FACEBOOK_POSTZEN_ENABLED!=='1'||!env.POSTZEN_API_KEY||!env.STUDIO_CACHE)return false;
 const key='midan-postzen-direct-credential-v1';
 try{
  const prior=await env.STUDIO_CACHE.get(key);
  if(prior){const p=JSON.parse(prior);const age=Date.now()-Date.parse(p.checkedAt);return p.ok===true&&age>=0&&age<900000}
  const ok=await probePostZen(env);
  await env.STUDIO_CACHE.put(key,JSON.stringify({ok,checkedAt:new Date().toISOString()}),{expirationTtl:ok?900:300});
  return ok;
 }catch{return false}
}
export async function run(env,eventMessageId=null){
 if(!hasProvider(env)||env.FACEBOOK_LIVE!=='1')return {state:'unconfigured'};
 const sql=db(env);
 try{
   const [c]=await q(sql,"select enabled from midan_facebook.control where id");
   if(!c?.enabled)return {state:'disabled'};
   if(eventMessageId!==null){
     // An RPC is only a wake-up, never authorization or content from the caller.
     const [event]=await q(sql,"select n.message_id from midan_facebook.confirmed_items n cross join midan_facebook.control c where c.id and c.enabled and n.message_id=$1 and n.message_id>c.baseline_mid and not exists(select 1 from midan_facebook.outbox o where o.message_id=n.message_id and o.state not in ('pending'))",[eventMessageId]);
     if(!event)return {state:'not_eligible'};
   }else {await externalProviderPreflight(sql,env);await studioProbe(sql,env).catch(()=>console.log('studio probe deferred'));await publerCredentialProbe(env).catch(()=>console.log('Publer credential probe deferred'));await publerMediaPreflight(env).catch(()=>console.log('Publer media probe deferred'));await zernioCredentialProbe(env).catch(()=>console.log('Zernio credential probe deferred'));await zernioMediaPreflight(env).catch(()=>console.log('Zernio media preflight deferred'));await postzenTransferBatch(sql,env).catch(()=>console.log('PostZen private media transfer deferred'));}
   const credentialReady=await zernioReady(env);
   const postzenReady=await postzenCredentialReady(env);
   const publerState=await publerRouteState(env);
   if(eventMessageId===null&&Math.floor(Date.now()/60000)%5===0){
    try{
     const rec=JSON.parse(await env.STUDIO_CACHE.get('midan-publer-credential-probe-v1')||'null');
     const age=Date.now()-Date.parse(rec?.checkedAt);
     const denied=rec?.ok===false&&[401,403].includes(rec?.status);
     if(age>=0&&age<(denied?300000:3600000)&&(denied||rec?.ok===true))
       await q(sql,"select midan_facebook.observe_access_v2($1::boolean)",[denied]);
    }catch{console.log('credential observation deferred')}
   }
   const zernioOutage=await zernioVerifiedOutage(env);
   const backup=await backupCredentials(env,eventMessageId===null).catch(()=>({}));
   const audit={};const start=Date.now();let processed=0;
   for(let i=0;i<(eventMessageId===null?5:1)&&Date.now()-start<20000;i++){const r=await claim(sql,env,credentialReady,postzenReady,publerState,zernioOutage,backup,audit);if(!r)break;if(!r.skip)await deliver(sql,r,env);processed++}
   if(eventMessageId===null){await poll(sql,env);
    if(audit.routes)await q(sql,"select midan_facebook.record_routes_v9(string_to_array($1::text,','),$2::boolean)",[audit.routes.join(','),audit.cooling]).catch(()=>console.log('route sample deferred'));
    if(!processed)await warmRegional(sql,env).catch(()=>console.log('regional backup deferred'))}
   return {state:'ok',processed};
 }finally{await sql.end({timeout:2})}
}
// This entrypoint is available only through an explicitly configured Service Binding.
// The public/default fetch handler is not changed.
export class FacebookWake extends WorkerEntrypoint {
 wake(messageId){
   const mid=String(messageId);
   if(!/^[1-9]\d{0,14}$/.test(mid)||this.env.FACEBOOK_LIVE!=='1')return {accepted:false};
   this.ctx.waitUntil(run(this.env,mid).then(r=>console.log(JSON.stringify({job:'midan-facebook-event-wake',messageId:mid,state:r.state,processed:r.processed||0}))).catch(()=>console.log('midan-facebook-event-deferred')));
   return {accepted:true};
 }
}
export default {
 async fetch(req,env){
  const u=new URL(req.url);
  if(req.method==='POST'&&u.hostname==='midan-facebook.internal'&&u.pathname==='/internal/tick'&&!u.search){
   try{
    const j=await req.json();if(!Number.isSafeInteger(j.slot)||Math.abs(Math.floor(Date.now()/60000)-j.slot)>2)return new Response(null,{status:403});
    const sql=db(env);let accepted;
    try{accepted=await q(sql,"insert into midan_facebook.tick_gate(id,last_slot) values(true,$1) on conflict(id) do update set last_slot=excluded.last_slot where midan_facebook.tick_gate.last_slot<excluded.last_slot returning last_slot",[j.slot])}finally{await sql.end({timeout:2})}
    if(!accepted.length)return Response.json({state:'duplicate_tick'});
    const r=env.FACEBOOK_LIVE==='0'?await probe(env):await run(env);await mediaProbe(env).catch(()=>console.log('midan-facebook media probe deferred'));return Response.json({state:r?.state||'probe_complete'},{headers:{'cache-control':'no-store'}})
   }catch{return new Response(null,{status:503})}
  }
  if(req.method!=='GET'||u.pathname!=='/health'||u.search)return new Response(null,{status:404});
  return Response.json({configured:hasProvider(env),liveSwitch:env.FACEBOOK_LIVE==='1'},{headers:{'cache-control':'no-store'}});
 },
 async scheduled(controller,env,ctx){ctx.waitUntil((env.FACEBOOK_LIVE==='0'?probe(env):run(env)).catch(()=>console.log('midan-facebook run deferred')))}
};

function collapseRepeatedLead(s){
 if(typeof s!=='string')return s;
 const m=/^([^\r\n]{24,350})\r?\n(?:[ \t]*\r?\n)*([^\r\n]{24,420})(?=\r?\n|$)/u.exec(s);
 if(!m)return s;
 const key=t=>t.normalize('NFC').replace(/ـ+\.ـ+/gu,'').replace(/[ـ\u200B\u200E\u200F]/gu,'').replace(/[ \t]+/gu,' ').trim();
 return key(m[1])===key(m[2])?m[1]+s.slice(m[0].length):s;
}
