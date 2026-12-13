import {hasAudioAndVideoTracks} from './telegram-lightest-video.mjs';
import {ownerHeadline} from './editorial-headline.mjs';

import {postgres} from './pg.mjs';
import {readOwnerRows} from './owner-source.mjs';
import {verifyOriginalVideo} from './original-video.mjs';
import {signedReaderRequest} from './native-reader-client.mjs';
import {verifiedCompleteMp4} from './complete-mp4-v4.mjs';
const MAX=19*1024*1024;
const MAX_SOURCE=200*1024*1024,MAX_OUTPUT=19000000;
const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
function safeMedia(raw){
 try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.href.length<=2048&&/^(?:[a-z0-9-]+\.)*(?:telesco\.pe|telegram-cdn\.org)$/i.test(u.hostname)&&u.pathname.endsWith('.mp4')?u.href:null;}catch{return null;}
}
function candidate(r,now){
 return r&&Number.isSafeInteger(r.id)&&r.id>=46&&r.textNodes===1&&!r.unsupported&&r.video===true&&Array.isArray(r.pics)&&r.pics.length===0&&Array.isArray(r.videos)&&r.videos.length===1&&safeMedia(r.videos[0])&&typeof r.body==='string'&&r.body.trim()===r.body&&r.body.length>0&&r.body.length<=30000&&Number.isFinite(Date.parse(r.at))&&Date.parse(r.at)>=now-21600000&&Date.parse(r.at)<=now+60000;
}
async function loadVideo(url){
 if(!safeMedia(url))throw Error('brand_source_invalid');
 return readVideo(url);
}
async function readVideo(url){
 const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(20000)});
 if(r.status===429){await r.body?.cancel();const e=Error('brand_source_rate_limit');e.retrySeconds=Math.max(300,Number(r.headers.get('retry-after'))||0);throw e;}
 if(!r.ok||!r.body||!/(video\/mp4|application\/octet-stream)/i.test(r.headers.get('content-type')||'')||Number(r.headers.get('content-length'))>MAX){await r.body?.cancel();throw Error('brand_source_unavailable');}
 const reader=r.body.getReader(),parts=[];let n=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX){await reader.cancel();throw Error('brand_source_size');}parts.push(value);}}finally{reader.releaseLock();}
 const blob=new Blob(parts,{type:'video/mp4'}),head=new Uint8Array(await blob.slice(0,16).arrayBuffer());
 if(blob.size<64||String.fromCharCode(...head.slice(4,8))!=='ftyp')throw Error('brand_source_invalid');
 return blob;
}
async function directCandidate(sql, expected) {
 const [r]=await sql`select midan_dispatch.pending_owner_webhook_video_v1(${expected?.id??null}::bigint) as item`;
 const item=r?.item;
 if(!item)return null;
 const id=Number(item.message_id), updateId=Number(item.update_id), at=new Date(item.published_at).toISOString(), body=item.payload?.text;
 if(expected&&(id!==expected.id||Date.parse(at)!==Date.parse(expected.at)||body!==expected.body||updateId!==expected.updateId))return null;
 return {id,updateId,at,body,file:item.payload.media[0]};
}
export async function prepareAdaptiveOwnerVideo(env,direct){
 const f=direct?.file;
 if(!direct||!f||!Number.isSafeInteger(f.file_size)||f.file_size<=MAX||f.file_size>MAX_SOURCE)throw Error('brand_source_invalid');
 const ref={channel:'private_source99',peerId:'4495241987',messageId:direct.id,expectedBytes:f.file_size,expectedEditedAt:0};
 const started=await signedReaderRequest(env,'POST','/v1/prepare',JSON.stringify(ref));
 if(started.status===429){await started.body?.cancel();const e=Error('brand_reader_busy');e.retrySeconds=Math.max(30,Number(started.headers.get('retry-after'))||30);throw e;}
 if(!started.ok){await started.body?.cancel();throw Error('brand_reader_http_'+started.status);}
 const j=await started.json();
 if(!/^[a-f0-9]{32}$/.test(j?.jobId||''))throw Error('brand_reader_job_identity');
 if(j.state==='running'){
  const e=Error('brand_reader_processing');e.retrySeconds=60;throw e;
 }
 if(j.state==='failed'){
  const e=Error('brand_reader_'+(/^[A-Z_]{1,60}$/.test(j.error||'')?j.error.toLowerCase():'failed'));e.retrySeconds=300;throw e;
 }
 const p=j.result;
 if(j.state!=='ready'||!p||p.peerId!==ref.peerId||p.messageId!==direct.id||p.originalBytes!==f.file_size||p.editedAt!==0||! /^[a-f0-9]{64}$/.test(p.originalSha256||'')||! /^[a-f0-9]{64}$/.test(p.sha256||'')||p.sha256===p.originalSha256||!Number.isSafeInteger(p.bytes)||p.bytes<64||p.bytes>MAX_OUTPUT||!Number.isSafeInteger(p.width)||p.width<2||!Number.isSafeInteger(p.height)||p.height<2||!Number.isFinite(p.duration)||p.duration<=0)throw Error('brand_reader_result_identity');
 const response=await signedReaderRequest(env,'GET','/v1/jobs/'+j.jobId+'/video');
 const file=await verifiedCompleteMp4(response);
 if(file.size!==p.bytes||file.sha256!==p.sha256)throw Error('brand_reader_output_integrity');
 try{const ack=await signedReaderRequest(env,'POST','/v1/jobs/'+j.jobId+'/ack','{}');await ack.body?.cancel();}catch{}
 return {bytes:file.bytes,proof:{provenance:'adaptive_compressed',input_sha256:p.originalSha256,output_sha256:p.sha256,identity:'none',category:'general',sensitive:true,input_bytes:p.originalBytes,output_bytes:p.bytes,duration:p.duration,resolution:[p.width,p.height],reader:{channel:ref.channel,peer_id:p.peerId,message_id:p.messageId,document_id:p.documentId,edited_at:p.editedAt,mode:p.mode,quality_floor_applied:p.qualityFloorApplied===true}}};
}
async function loadTelegramVideo(env,file){
 if(!env.TELEGRAM_BOT_TOKEN||!file||!/^[A-Za-z0-9_-]{20,512}$/.test(file.file_id||'')||!Number.isSafeInteger(file.file_size)||file.file_size<64||file.file_size>MAX)throw Error('brand_source_invalid');
 const base='https://api.telegram.org';
 const r=await fetch(base+'/bot'+env.TELEGRAM_BOT_TOKEN+'/getFile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({file_id:file.file_id}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(r.status===429){await r.body?.cancel();const e=Error('brand_source_rate_limit');e.retrySeconds=Math.max(300,Number(r.headers.get('retry-after'))||0);throw e;}
 if(!r.ok){await r.body?.cancel();throw Error('brand_source_unavailable');}
 const result=await r.json(),f=result.result,p=f?.file_path;
 if(result.ok!==true||f.file_unique_id!==file.file_unique_id||f.file_size!==file.file_size||typeof p!=='string'||p.length>512||!p.split('/').every(x=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/.test(x)))throw Error('brand_source_invalid');
 const blob=await readVideo(base+'/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+p);
 if(blob.size!==file.file_size)throw Error('brand_source_invalid');
 return blob;
}
export async function inspectNativeOwnerVideo(){
 try{const rows=await readOwnerRows();return {state:'observed',observed:rows.length,videoOnly:rows.filter(r=>candidate(r,Date.now())).length,sourceD1:false};}
 catch(e){return {state:'unavailable',reason:/^http_[0-9]{3}$|^[a-z_]{3,30}$/.test(e?.message||'')?e.message:'source_unavailable'};}
}
export async function prepareNativeOwnerVideo(env,snapshot=null,expected=null){
 if(env.LIVE_SEND!=='1'||env.LEGACY_NEWS_DISABLED!=='1')return {state:'authority_closed'};
 if(!env.SENDER_DB||!env.STAGED_MEDIA)return {state:'unavailable'};
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 const lease=crypto.randomUUID();let held=false,outcome='brand_no_candidate',delay=0,stage='claim';
 try{
  const [g]=await sql`select midan_dispatch.claim_video_worker(${lease}::uuid) as claim`;
  if(!g?.claim)return {state:'cooldown_or_closed'};
  held=true;
  stage='lookup';
  const direct=await directCandidate(sql,expected);
  let picked=direct;
  if(!direct){
   if(expected){
    const k='private-source99:'+expected.id,u='https://t.me/Private_Source99/'+expected.id,id='private-source99-'+expected.id;
    const [q]=await sql`select midan_dispatch.is_known(${k},${u},${id}) or exists(select 1 from midan_dispatch.jobs where source_key=${k}) as known`;
    return q?.known?{state:'known',sourceKey:k}:{state:'source_not_observed'};
   }
   const rows=(await (snapshot||readOwnerRows())).filter(r=>candidate(r,Date.now())).sort((a,b)=>a.id-b.id);
   for(const row of rows.slice(0,25)){
    const k='private-source99:'+row.id,u='https://t.me/Private_Source99/'+row.id,id='private-source99-'+row.id;
    const [q]=await sql`select midan_dispatch.is_known(${k},${u},${id}) or exists(select 1 from midan_dispatch.jobs where source_key=${k}) as known`;
    if(q?.known===false){picked=row;break;}
   }
  }
  if(!picked)return {state:'idle'};
  const r=picked,rawTitle=r.body.split(/\r?\n/).find(x=>x.trim())?.trim()||'فيديو';
  const title=ownerHeadline(r.body);
  const draft={id:'private-source99-'+r.id,sourceKey:'private-source99:'+r.id,sourceUrl:'https://t.me/Private_Source99/'+r.id,sourceId:'private-source99',source:'خاص بميدان الخبر',title,fullText:r.body,publishedAt:r.at,priority:'high',category:'local',verification:'source_report',editorialApproved:true,isOfficialDecision:false,mediaRightsVerified:true,images:[],sourceMediaKind:'video',hasOriginalVideo:true,ownerVideo:true,...(direct?{ownerVideoWebhookUpdate:direct.updateId}:{ownerVideoSource:safeMedia(r.videos[0])}),ownerBodySha256:await hash(new TextEncoder().encode(r.body))};
  stage='source';
  let lower=null;
  const alt=expected?.quality;
  if(direct&&alt&&alt.sourceUnique===direct.file.file_unique_id&&alt.file_unique_id!==direct.file.file_unique_id&&alt.file_id!==direct.file.file_id){
   try{
    const verified=await verifyOriginalVideo(await loadTelegramVideo(env,alt));
    if(hasAudioAndVideoTracks(verified.bytes))lower=verified;
   }catch(e){if(e?.message==='brand_source_rate_limit')throw e;}
  }
  const adaptive=!lower&&direct&&direct.file.file_size>MAX;
  const original=lower||adaptive?null:direct?await loadTelegramVideo(env,direct.file):await loadVideo(draft.ownerVideoSource);
  stage='integrity';
  const {bytes:verifiedBytes,proof}=lower??(adaptive?await prepareAdaptiveOwnerVideo(env,direct):await verifyOriginalVideo(original));
  if(!direct){
   const current=(await readOwnerRows()).find(x=>x.id===r.id);
   if(!candidate(current,Date.now())||current.body!==r.body||current.at!==r.at||safeMedia(current.videos[0])!==draft.ownerVideoSource)throw Error('brand_source_changed');
  }
  stage='storage';
  await env.STAGED_MEDIA.put('official-mp4-v1:'+proof.output_sha256,verifiedBytes,{expirationTtl:172800});
  stage='database';
  const [saved]=await sql`select midan_dispatch.register_native_owner_video(${lease}::uuid,${JSON.stringify(draft)}::text,${sql.json(proof)}::jsonb) as state`;
  outcome='verified';
  return {state:saved?.state||'deferred',sourceKey:draft.sourceKey};
 }catch(e){const msg=String(e?.message||'');outcome=/^brand_(?:[a-z_]+|http_[0-9]{3}(?:_[a-z_]+)?)$/.test(msg)&&msg.length<=120?msg:'brand_'+stage+(/^(?:TimeoutError|AbortError)$/.test(e?.name||'')?'_timeout':e?.name==='TypeError'?'_type_error':e?.name==='RangeError'?'_range_error':'_failed');delay=Number.isSafeInteger(e?.retrySeconds)&&e.retrySeconds>0?e.retrySeconds:0;return {state:'deferred',reason:outcome};}
 finally{if(held){try{await sql`select midan_dispatch.release_video_worker(${lease}::uuid,${outcome},${Math.min(604800,delay)}::integer)`;}catch{console.log('midan-pg-video-gate-release-deferred');}}await sql.end({timeout:1});}
}

