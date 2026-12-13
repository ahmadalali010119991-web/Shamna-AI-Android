import {cleanNews,cleanArticle,showLink} from './publication-policy.mjs';
import {wakeFacebook} from './instant-wake-sender.mjs';
import {lookupQueuedFromReader} from './video-receipt-reader-fallback.mjs';
import {resolveVideoObservation} from './channel-video-ledger.mjs';
import {allowsPreparedVideo} from './adaptive-send-guard.mjs';
import {resolvePendingChannelVideo} from './telegram-video-receipt.mjs';
import {ownerHeadline} from './editorial-headline.mjs';
import preflight from './preflight.mjs';

import {postgres} from './pg.mjs';
import {prepare,verifyReceipt,projectArticle,selfTest,regionalNativePhotoCount} from './transport.mjs';
const role='midan_dispatch_sender_login_v1';
const owner='midan-postgres-publisher-v1';
const hex=/^[a-f0-9]{64}$/;
function response(x,status=200){return Response.json(x,{status,headers:{'cache-control':'no-store'}});}
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
function db(env){return postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});}
function transportErrorCategory(e){const m=String(e?.message||'').toLowerCase();return /redirect/.test(m)?'redirect':/header/.test(m)?'headers':/abort|timeout/.test(m)?'timeout':/body|formdata|stream/.test(m)?'body':/subrequest|resource|limit|quota/.test(m)?'runtime_limit':/network|fetch|connect|socket|dns|tls/.test(m)?'network':/url/.test(m)?'url':/not a function|not implemented|unsupported/.test(m)?'runtime_api':e?.name==='TypeError'?'other_type_error':'other';}
async function tg(env,method,body,headers={'content-type':'application/json'},timeout=8000){
 if(!env.TELEGRAM_BOT_TOKEN)throw Error('bot_not_configured');
 const r=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers,body,redirect:'manual',signal:AbortSignal.timeout(timeout)});
 if(r.status>=300&&r.status<400){await r.body?.cancel();const e=Error('telegram_redirect_refused');e.httpStatus=r.status;throw e;}
 const j=await r.json();if(!r.ok||j.ok!==true||!j.result){const e=Error('telegram_unconfirmed');e.httpStatus=r.status;e.telegramCode=Number.isInteger(j.error_code)?j.error_code:null;e.retryAfter=Number.isInteger(j.parameters?.retry_after)?j.parameters.retry_after:null;e.definiteReject=j.ok===false&&e.telegramCode===r.status&&[400,401,403,429].includes(r.status);throw e;}return j.result;
}
async function readiness(env){
 const sql=db(env);try{
 const [r]=await sql`select session_user as login, enabled, has_function_privilege(current_user,'midan_dispatch.claim_prepared(text,bigint)','execute') as claim, has_function_privilege(current_user,'midan_dispatch.confirm_delivery(uuid,jsonb,jsonb)','execute') as confirm, has_column_privilege(current_user,'midan_dispatch.authority','enabled','update') as can_enable from midan_dispatch.authority where id`;
 const [journal]=await sql`select has_function_privilege(current_user,'midan_dispatch.stage_sender_receipt(uuid,jsonb,jsonb)','execute') as allowed,count(*)::int as pending from midan_dispatch.sender_receipt_journal`;
 const s=await selfTest();let bot=false,channel=false,webhookPresent=false,pendingUpdates=null,privateSourceMember=false;const transportProbe={manual:false};try{const p=await preflight.fetch(new Request('https://publisher.internal/readiness'),env);const j=await p.json();bot=j.correctBot===true;channel=j.correctChannel===true&&j.canPost===true;webhookPresent=typeof j.webhookHost==='string'&&j.webhookHost.length>0;pendingUpdates=Number.isSafeInteger(j.pendingUpdates)?j.pendingUpdates:null;privateSourceMember=j.privateSource?.member===true;}catch{}
 try{const x=await tg(env,'getMe',JSON.stringify({}));transportProbe.manual=x?.is_bot===true&&String(x.username).toLowerCase()===String(env.TELEGRAM_BOT_USERNAME).toLowerCase();}catch(e){transportProbe.manualFailure=transportErrorCategory(e);transportProbe.manualHttp=e?.httpStatus??null;}
 return {transportProbe,journalReady:journal?.allowed===true,journalPending:journal?.pending??null,database:r?.login===role,authorityEnabled:r?.enabled===true,claim:r?.claim===true,confirm:r?.confirm===true,canEnableAuthority:r?.can_enable===true,transportTests:s.passed.length,negativeTests:s.checks.length,bot,channel,webhookPresent,pendingUpdates,privateSourceMember,liveSwitch:env.LIVE_SEND==='1',d1Binding:!!env.DB,newsPathUsesD1:false};
 }finally{await sql.end({timeout:1});}
}
async function sourcePhotoFiles(refs,mid=null,startIndex=0){
 const files=[],maxFile=5*1024*1024,maxTotal=18*1024*1024;
 let total=0;
 for(let offset=0;offset<refs.length;offset+=4){
  const batch=await Promise.all(refs.slice(offset,offset+4).map(async (url,index)=>{
   const src=Number.isSafeInteger(mid)?'https://midan-archive.midan-khabar.workers.dev/media/article-photo/'+mid+'/'+(startIndex+offset+index):url;
   const r=await fetch(src,{redirect:'manual',headers:{accept:'image/jpeg,image/png,image/webp','user-agent':'Mozilla/5.0',referer:'https://t.me/'},signal:AbortSignal.timeout(10000)});
   const mime=(r.headers.get('content-type')||'').split(';')[0],length=Number(r.headers.get('content-length'));
   const kind=['image/jpeg','image/png','image/webp'].includes(mime);
   if(!r.ok||!r.body||!kind||length>maxFile){await r.body?.cancel();throw Error('source_photo_unavailable_'+r.status);}
   const reader=r.body.getReader(),parts=[];let bytes=0;
   try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>maxFile){await reader.cancel();throw Error('source_photo_size');}parts.push(part.value);}}finally{reader.releaseLock();}
   const blob=new Blob(parts,{type:mime});
   const b=new Uint8Array(await blob.slice(0,16).arrayBuffer());
   if(!(mime==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255||mime==='image/png'&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71||mime==='image/webp'&&b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80))throw Error('source_photo_signature');
   return {blob};
  }));
  total+=batch.reduce((n,x)=>n+x.blob.size,0);if(total>maxTotal)throw Error('source_photo_total_size');
  files.push(...batch);
 }
 return files;
}

async function renderRegionalCards(env,a,mid=null){
 const refs=a.regionalPhotoRefs,output=new Array(refs.length),view='https://midan-card-preparation.internal/render-regional';
 for(let offset=0;offset<refs.length;offset+=1){
  const tasks=[];
  for(let i=offset;i<Math.min(offset+1,refs.length);i++){
   tasks.push((async()=>{
    const item={title:cleanNews(a.title,true)||'خبر',fullText:i===0&&a.fullText.length<=450?cleanNews(a.fullText,true):'',source:a.source,date:a.publishedAt,sourceUrl:a.sourceUrl,position:i,total:refs.length};
    const key='regional-card-album-v3:'+await sha(new TextEncoder().encode(JSON.stringify([item,refs[i]])));
    const found=await env.STAGED_MEDIA.get(key);
    if(hex.test(found||'')){
     const bytes=await env.STAGED_MEDIA.get('official-jpeg-v1:'+found,{type:'arrayBuffer'});
     if(bytes&&await sha(bytes)===found){output[i]={sha256:found,blob:new Blob([bytes],{type:'image/jpeg'})};return;}
    }
    const [photo]=await sourcePhotoFiles([refs[i]],mid,i);
    const body=new FormData();
    body.set('item',JSON.stringify(item));body.set('photo',photo.blob,'source');
    const res=await env.REGIONAL_CARD_RENDERER.fetch(new Request(view,{method:'POST',body}));
    if(!res.ok){const error=await res.json().catch(()=>null),reason=error?.reason||'';throw Error(/^([a-z0-9_]{3,64})$/.test(reason)?reason:'regional_render_http_'+res.status);}
    const bytes=await res.arrayBuffer(),h=await sha(bytes);
    if(h!==res.headers.get('x-card-sha256')||bytes.byteLength<100||bytes.byteLength>1350000||res.headers.get('content-type')!=='image/jpeg')throw Error('regional_card_integrity');
    await env.STAGED_MEDIA.put('official-jpeg-v1:'+h,bytes,{expirationTtl:172800});
    await env.STAGED_MEDIA.put(key,h,{expirationTtl:172800});
    output[i]={sha256:h,blob:new Blob([bytes],{type:'image/jpeg'})};
   })());
  }
  await Promise.all(tasks);
 }
 return output;
}

async function packet(env,row,manifest,at=Date.now()){
 if(!manifest||!Array.isArray(manifest.references)||!Array.isArray(manifest.finalCardHashes)||manifest.references.length!==manifest.finalCardHashes.length||manifest.references.length>30)throw Error('invalid_manifest');
 const cards=[];
 for(const h of manifest.finalCardHashes){
  if(typeof h!=='string'||!hex.test(h))throw Error('invalid_card_hash');
  const bytes=await env.STAGED_MEDIA.get('official-jpeg-v1:'+h,{type:'arrayBuffer'});
  if(!bytes||bytes.byteLength<100||bytes.byteLength>1350000||await sha(bytes)!==h)throw Error('card_unavailable');
  const b=new Uint8Array(bytes);if(b[0]!==255||b[1]!==216)throw Error('card_format');
  cards.push({sha256:h,blob:new Blob([bytes],{type:'image/jpeg'})});
 }
 let brand=null;
 if(row.approved_draft?.hasOriginalVideo===true){brand=await loadStagedBrand(env,manifest.branding);if(!brand)return {state:'wait_video'};}else if(manifest.branding)return {state:'invalid_manifest'};
 let sourcePhotos;
 if(regionalNativePhotoCount(row.approved_draft||{})){
  try{sourcePhotos=await renderRegionalCards(env,cleanArticle(row.approved_draft));}catch{return {state:'wait_regional_photos'};}
 }
 return prepare({source_key:row.source_key,source_url:row.source_url,rights_basis:manifest.rightsBasis,article_draft:JSON.stringify(row.approved_draft)},{references:manifest.references,cards,brand,sourcePhotos,requireRegionalPhotos:true},at);
}
async function repairRegionalPreview(sql,env){
 const [row]=await sql`select * from midan_dispatch.claim_regional_preview_repair_v1()`;
 if(!row?.mid)return null;
 const mid=Number(row.mid),a=row.draft;
 let outcome='retry';
 try{
  a.regionalPhotoRefs=row.photos;
  const sourcePhotos=await renderRegionalCards(env,a,mid);
  const prepared=prepare({source_key:a.sourceKey,source_url:a.sourceUrl,rights_basis:'original_summary',article_draft:JSON.stringify(a)}, {sourcePhotos,requireRegionalPhotos:true},Date.parse(a.publishedAt));
  if(prepared.state!=='prepared'||!(prepared.transport.body instanceof FormData))throw Error('invalid repair content');
  const form=prepared.transport.body,originalMethod=prepared.transport.method;
  form.delete('allow_paid_broadcast');form.set('message_id',String(mid));
  if(originalMethod==='sendPhoto'){
   const blob=form.get('photo'),caption=form.get('caption');
   form.delete('photo');form.delete('caption');form.delete('parse_mode');
   form.set('original',blob,blob.type==='image/png'?'original.png':blob.type==='image/webp'?'original.webp':'original.jpg');
   form.set('media',JSON.stringify({type:'photo',media:'attach://original',caption,parse_mode:'HTML',show_caption_above_media:false}));
  }
  const result=await tg(env,originalMethod==='sendPhoto'?'editMessageMedia':'editMessageText',form,{},22000);
  if(result.message_id===mid&&await verifyReceipt(prepared,result)){const [saved]=await sql`select midan_dispatch.record_regional_cards_v1(${mid}::bigint,${sql.json(prepared.finalCardHashes)}::jsonb) as ok`;if(saved?.ok===true)outcome='confirmed';}
  else outcome='unverified';
 }catch(e){if(e.definiteReject===true&&[400,401,403].includes(e.httpStatus))outcome='rejected';
  try{const reason=/^(source_photo_\w{1,45}|regional_\w{1,60}|browser_\w{1,60}|native_\w{1,60}|design_\w{1,60}|invalid repair content|regional_reference_invalid)$/.test(e?.message||'')?e.message:transportErrorCategory(e);
   await env.STAGED_MEDIA.put('regional-photo-repair-diagnostic:'+mid,JSON.stringify({reason,httpStatus:e?.httpStatus??null,at:new Date().toISOString()}),{expirationTtl:3600});}catch{} }
 await sql`select midan_dispatch.finish_regional_preview_repair_v1(${mid}::bigint,${outcome})`;
 return {state:'regional_preview_'+outcome,mid};
}

async function dispatch(env,sourceKey=null){
 if(sourceKey!==null&&(typeof sourceKey!=='string'||sourceKey.length<1||sourceKey.length>1000||/[\u0000-\u0020]/.test(sourceKey)))return {state:'invalid_source_key'};
 if(env.LIVE_SEND!=='1'||(sourceKey!==null&&env.LEGACY_NEWS_DISABLED!=='1'))return {state:'live_switch_closed'};
 const sql=db(env);try{
  const [a]=await sql`select midan_dispatch.acquire(${owner},150) as epoch`;if(a?.epoch==null)return {state:'authority_closed'};
  const epoch=String(a.epoch);
  if(sourceKey===null){const recovered=await recoverPendingReceipt(sql,env);if(recovered)return recovered;
   try{await sql`select midan_dispatch.queue_regional_reference_v1()`;}catch{console.log('midan-regional-reference-deferred');}}
  const rows=sourceKey===null?await sql`select * from midan_dispatch.claim_prepared(${owner},${epoch}::bigint)`:await sql`select * from midan_dispatch.claim_prepared_source(${owner},${epoch}::bigint,${sourceKey})`;const row=rows[0];if(!row){if(sourceKey===null){try{const repaired=await repairRegionalPreview(sql,env);if(repaired)return repaired;}catch{console.log('midan-regional-preview-repair-deferred');}}return {state:'idle'};}
  const [v]=await sql`select midan_dispatch.verified_delivery(${row.attempt}::uuid) as manifest`;
  const prepared=await packet(env,row,v?.manifest);if(prepared.state!=='prepared')return {state:prepared.state};
  if(!allowsPreparedVideo(row,prepared,v?.manifest))return {state:'original_video_required'};
  if(!env.TELEGRAM_BOT_TOKEN)return {state:'bot_not_configured'};
  const [gate]=sourceKey===null?await sql`select midan_dispatch.start_prepared_send(${owner},${epoch}::bigint,${row.attempt}::uuid) as allowed`:await sql`select midan_dispatch.start_prepared_source_send(${owner},${epoch}::bigint,${sourceKey},${row.attempt}::uuid) as allowed`;if(gate?.allowed!==true)return {state:'send_not_authorized'};
  // A single external attempt only. Unknown outcomes are never blindly retried.
  let receipt,result;const method=prepared.transport.method;
  try {result=await tg(env,method,prepared.transport.body,prepared.transport.headers,prepared.article.hasOriginalVideo===true?60000:18000);if(result.message_id===0&&result.date===0&&prepared.article.hasOriginalVideo===true&&['sendVideo','sendRichMessage'].includes(method)){
   const observedAt=Date.now();
   const provisional=JSON.stringify({attempt:row.attempt,method,result,observedAt});
   if(new TextEncoder().encode(provisional).length>400000)throw Error('provisional_receipt_size');
   await env.STAGED_MEDIA.put('postgres-raw-receipt-v1:'+row.attempt,provisional,{expirationTtl:172800});
   const final=await resolveQueuedVideo(sql,env,result,row,observedAt);
   if(!final)return {state:'channel_receipt_pending'};
   result=final;
  }
  await recordRawReceipt(sql,env,row.attempt,method,result);receipt=await verifyReceipt(prepared,result,async id=>tg(env,'getFile',JSON.stringify({file_id:id})));}catch(e){const diagnostic={stage:result?'verify_receipt':'telegram_send',method,httpStatus:e?.httpStatus??null,telegramCode:e?.telegramCode??null,retryAfter:e?.retryAfter??null,errorClass:['TimeoutError','AbortError','TypeError','SyntaxError'].includes(e?.name)?e.name:'other',errorCategory:transportErrorCategory(e),observedMessageId:Number.isSafeInteger(result?.message_id)?result.message_id:null};try{await env.STAGED_MEDIA.put('postgres-attempt-diagnostic-v1:'+row.attempt,JSON.stringify(diagnostic),{expirationTtl:172800});}catch{}console.log(JSON.stringify({job:'midan-pg-send-diagnostic',...diagnostic}));if(!result&&e?.definiteReject===true){try{const [r]=await sql`select midan_dispatch.reject_telegram_send_v1(${row.attempt}::uuid,${e.httpStatus}::integer,${e.retryAfter}::integer) as state`;return {state:r?.state||'uncertain_transport'};}catch{}}return {state:'uncertain_transport'};}
  if(!receipt){const diagnostic={stage:'receipt_mismatch',method,observedMessageId:Number.isSafeInteger(result?.message_id)?result.message_id:null};try{await env.STAGED_MEDIA.put('postgres-attempt-diagnostic-v1:'+row.attempt,JSON.stringify(diagnostic),{expirationTtl:172800});}catch{}console.log(JSON.stringify({job:'midan-pg-send-diagnostic',...diagnostic}));return {state:'uncertain_receipt'};}
  const article=projectArticle(prepared.article,receipt);
  const stored=await storeReceipt(sql,env,row.attempt,receipt,article);if(stored==='receipt_conflict')return {state:stored};
  try{return await finishReceipt(sql,env,row.attempt,receipt,article)}catch{return {state:'receipt_index_pending'};}
 }finally{await sql.end({timeout:1});}
}
export default {async fetch(req,env){const u=new URL(req.url);
 if(u.hostname!=='midan-postgres-publisher.internal')return new Response(null,{status:404});
 try{if(req.method==='POST'&&u.pathname==='/record-probe')return await persistProbe(req,env);if(req.method==='GET'&&u.pathname==='/readiness')return response(await readiness(env));
 if(req.method==='POST'&&u.pathname==='/dispatch')return response(await dispatch(env));
 return new Response(null,{status:404});}catch(e){return response({state:'deferred',code:/^[A-Z0-9_]{5,24}$/.test(e?.code||'')?e.code:undefined},503);}
}};

async function persistProbe(req,env){
 const input=await req.json().catch(()=>({}));
 const r=await readiness(env);
 const report=input?.report??{};
 const clean={};
 for(const k of ['intakeStatus','candidates','inserted','transportPassed','transportStatus','transportFailure','preparationStatus','preparationState','cards','reason','phase','code']){
  const v=report[k];if(typeof v==='number'||typeof v==='boolean'||typeof v==='string'&&v.length<=120&&/^[a-zA-Z0-9_ -]+$/.test(v))clean[k]=v;
 }
 const bot=input?.legacyBot;
 const legacyBot=bot&&{correctBot:bot.correctBot===true,correctChannel:bot.correctChannel===true,canPost:bot.canPost===true};
 const sql=db(env);
 try{
 const [count]=await sql`select count(*)::int as ready from midan_dispatch.prepared_delivery p join midan_dispatch.jobs j using(source_key) where p.revoked_at is null and p.valid_until>now() and j.state='queued' and not midan_dispatch.is_known(j.source_key,j.source_url,j.article_id)`;
 r.readyPackets=count?.ready??0;r.shadow=clean;r.legacyBot=legacyBot||null;
 const [latest]=await sql`select message_id,article_id from midan_dispatch.jobs where state='confirmed' order by message_id desc limit 1`;
 const [prior]=await sql`select result->'archiveCheck' as archive_check,result->'publicCheck' as public_check from midan_dispatch.sender_runtime_probe where id`;
 if(latest){const mid=Number(latest.message_id);r.archiveCheck=prior?.archive_check?.ok===true&&prior.archive_check.mid===mid?prior.archive_check:await inspectArchiveArticle(mid,latest.article_id);r.publicCheck=prior?.public_check?.state==='observed'&&prior.public_check.head>=mid?prior.public_check:await inspectPublicHead();}
 await sql`insert into midan_dispatch.sender_runtime_probe(id,checked_at,result) values(true,clock_timestamp(),${sql.json(r)}::jsonb) on conflict(id) do update set checked_at=excluded.checked_at,result=excluded.result`;
 return response(r);
 }finally{await sql.end({timeout:1});}
}

export {readiness as postgresPublisherReadiness,dispatch as dispatchPostgresNews,persistProbe as persistProductionProbe};

async function storeReceipt(sql,env,attempt,receipt,article){
 let stored;
 try{const [r]=await sql`select midan_dispatch.stage_sender_receipt(${attempt}::uuid,${sql.json(receipt)}::jsonb,${sql.json(article)}::jsonb) as stored`;stored=r?.stored===true;}
 catch{stored=null;}
 if(stored===false)return 'receipt_conflict';
 if(stored===null){try{await env.STAGED_MEDIA.put('postgres-receipt-v1:'+attempt,JSON.stringify({attempt,receipt,article}),{expirationTtl:172800});}catch{return 'receipt_not_durable';}}
 return 'recorded';
}
async function finishReceipt(sql,env,attempt,receipt,article){
 const [r]=await sql`select midan_dispatch.confirm_delivery(${attempt}::uuid,${sql.json(receipt)}::jsonb,${sql.json(article)}::jsonb) as state`;
 if(r?.state==='indexed')await wakeFacebook(env,receipt.message_id);
 if(['indexed','tombstoned'].includes(r?.state)){
  try{await sql`delete from midan_dispatch.sender_receipt_journal where attempt=${attempt}::uuid`;}catch{}
  try{await env.STAGED_MEDIA.delete('postgres-receipt-v1:'+attempt);}catch{}
  try{await sql`select midan_dispatch.clear_raw_receipt_v1(${attempt}::uuid)`;}catch{}
  try{await env.STAGED_MEDIA.delete('postgres-raw-receipt-v1:'+attempt);}catch{}
 }
 return {state:r?.state||'receipt_index_pending',messageId:receipt.message_id};
}
export async function reconcilePostgresReceipt(env,sourceKey){
 if(!/^private-source99:[1-9][0-9]{0,11}$/.test(sourceKey)||!env.SENDER_DB)return null;
 const sql=db(env);try{return await recoverPendingReceipt(sql,env,sourceKey);}finally{await sql.end({timeout:1});}
}

async function recoverPendingReceipt(sql,env,sourceKey=null){
 const pending=await sql`select j.attempt,j.source_key,j.article_id,j.source_url,r.receipt,r.article from midan_dispatch.jobs j left join midan_dispatch.sender_receipt_journal r on r.attempt=j.attempt where j.state in ('sending','uncertain') and (${sourceKey}::text is null or j.source_key=${sourceKey}) and (${sourceKey}::text is not null or j.state='uncertain' or j.deadline<=clock_timestamp()) and (r.attempt is not null or j.published_at>now()-interval '48 hours') order by (r.attempt is not null) desc,j.published_at desc limit 8`;
 for(const row of pending){
  let x=row.receipt&&row.article?{attempt:row.attempt,receipt:row.receipt,article:row.article}:null;
  if(!x){try{x=await env.STAGED_MEDIA.get('postgres-receipt-v1:'+row.attempt,'json');}catch{}}
  if(!x){try{x=await recoverRawReceipt(sql,env,row);}catch{}if(!x)continue;}
  if(x.attempt!==row.attempt||x.article?.sourceKey!==row.source_key||x.article?.id!==row.article_id||x.article?.sourceUrl!==row.source_url||String(x.article?.channelMessageId)!==String(x.receipt?.message_id))return {state:'receipt_identity_conflict'};
  try{
   if(!row.receipt){const staged=await storeReceipt(sql,env,row.attempt,x.receipt,x.article);if(staged==='receipt_conflict')return {state:staged};}
   return {...await finishReceipt(sql,env,row.attempt,x.receipt,x.article),recovered:true};
  }catch{return {state:'receipt_index_pending'};}
 }
 return null;
}

async function loadStagedBrand(env,proof){
 const h=proof?.output_sha256;
 const unmodified=proof?.provenance==='original_unmodified';
 if(!hex.test(h||'')||!hex.test(proof?.input_sha256||'')||!Number.isSafeInteger(proof.output_bytes)||proof.output_bytes<64||proof.output_bytes>19*1024*1024)return null;
 if(unmodified){
  if(h!==proof.input_sha256||proof.identity!=='none'||proof.sensitive!==true)return null;
 }else if(h===proof.input_sha256||!['09','10','13','none'].includes(proof.identity)||!['general','breaking','major_report'].includes(proof.category)||typeof proof.sensitive!=='boolean'||proof.identity!==(proof.sensitive?'none':({general:'09',breaking:'10',major_report:'13'})[proof.category])||!Number.isFinite(proof.duration)||proof.duration<=0||!Array.isArray(proof.resolution)||proof.resolution.length!==2||proof.resolution.some(x=>!Number.isSafeInteger(x)||x<2||x>8192))return null;
 const raw=await env.STAGED_MEDIA.get('official-mp4-v1:'+h,{type:'arrayBuffer'});
 if(!raw||raw.byteLength!==proof.output_bytes||await sha(raw)!==h)return null;
 const bytes=new Uint8Array(raw);
 if(String.fromCharCode(...bytes.slice(4,8))!=='ftyp')return null;
 return {blob:new Blob([bytes],{type:'video/mp4'}),proof};
}

async function inspectPublicHead(){try{const r=await fetch('https://t.me/s/maydan_alkhabar',{redirect:'manual',headers:{accept:'text/html','user-agent':'Mozilla/5.0'},signal:AbortSignal.timeout(8000)});if(!r.ok||!r.body||!String(r.headers.get('content-type')).includes('text/html'))return {state:'unavailable',status:r.status};const reader=r.body.getReader(),dec=new TextDecoder(),parts=[];let n=0;try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>1048576){await reader.cancel();return {state:'too_large'};}parts.push(dec.decode(x.value,{stream:true}));}}finally{reader.releaseLock();}parts.push(dec.decode());const html=parts.join('');if(!html.includes('tgme_channel_history'))return {state:'identity'};const ids=[...html.matchAll(/data-post="maydan_alkhabar\/(\d+)"/gi)].map(x=>Number(x[1]));const keys=[...html.matchAll(/article=(voice-suhebb0-(?:48518|48526|48528|48529)|sana-2647719|private-source99-46)(?:[&"'<>]|$)/g)].map(x=>x[1]);return {state:ids.length?'observed':'empty',head:ids.length?Math.max(...ids):null,first:ids.length?Math.min(...ids):null,count:ids.length,matched:[...new Set(keys)]};}catch(e){return {state:'unavailable',reason:transportErrorCategory(e)};}}

async function inspectArchiveArticle(mid,id){if(!Number.isSafeInteger(mid)||mid<=0||typeof id!=='string')return {ok:false,mid};try{const u=new URL('https://midan-archive.midan-khabar.workers.dev/api/article');u.searchParams.set('mid',String(mid));const r=await fetch(u,{redirect:'manual',headers:{accept:'application/json'},signal:AbortSignal.timeout(8000)});if(!r.ok||!String(r.headers.get('content-type')).includes('application/json'))return {ok:false,mid,status:r.status};const j=await r.json(),a=j?.article;return {ok:Number(a?.channelMessageId)===mid&&a?.id===id&&a?.fullTextRecorded===true,mid,fullTextRecorded:a?.fullTextRecorded===true,hasVideo:a?.hasVideo===true,hasShareImage:!!a?.shareImageUrl};}catch(e){return {ok:false,mid,reason:transportErrorCategory(e)};}}

async function recordRawReceipt(sql,env,attempt,method,result){
 if(!Number.isSafeInteger(result?.message_id)||result.message_id<=0||String(result?.chat?.id)!=='-1004321446340'||result.chat.type!=='channel'||String(result.chat.username).toLowerCase()!=='maydan_alkhabar')return false;
 try{const [r]=await sql`select midan_dispatch.stage_raw_receipt_v1(${attempt}::uuid,${method}::text,${sql.json(result)}::jsonb) as saved`;return r?.saved===true;}catch{
  try{const raw=JSON.stringify({attempt,method,result});if(new TextEncoder().encode(raw).length<=400000){await env.STAGED_MEDIA.put('postgres-raw-receipt-v1:'+attempt,raw,{expirationTtl:172800});return true;}}catch{}
  return false;
 }
}
async function resolveQueuedVideo(sql,env,pending,row,observedAt){
 let a;
 try{a=await resolveVideoObservation(sql,pending,row,observedAt);}catch{}
 if(a===false)return null;
 if(a)return a;
 const prior=await resolvePendingChannelVideo(env.STAGED_MEDIA,pending,row.source_key,observedAt);
 if(prior)return prior;
 try{const proof=await lookupQueuedFromReader(sql,env,pending,row,observedAt);return proof||null;}catch{return null;}
}
export async function reconcileObservedVideo(env,articleId){
 if(!env.SENDER_DB||typeof articleId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(articleId))return null;
 const sql=db(env);try{
  const [r]=await sql`select source_key from midan_dispatch.jobs where article_id=${articleId} and state in ('sending','uncertain')`;
  return r?.source_key?await recoverPendingReceipt(sql,env,r.source_key):null;
 }finally{await sql.end({timeout:1}).catch(()=>{});}
}
async function recoverRawReceipt(sql,env,row){
 let [r]=await sql`select midan_dispatch.load_raw_receipt_v1(${row.attempt}::uuid) as raw`;
 if(!r?.raw){let cached;try{cached=await env.STAGED_MEDIA.get('postgres-raw-receipt-v1:'+row.attempt,'json');}catch{}if(!cached||cached.attempt!==row.attempt)return null;
 const observed=cached.result?.message_id===0?await resolveQueuedVideo(sql,env,cached.result,row,cached.observedAt):cached.result;
 if(!observed||!await recordRawReceipt(sql,env,row.attempt,cached.method,observed))return null;
 [r]=await sql`select midan_dispatch.load_raw_receipt_v1(${row.attempt}::uuid) as raw`;}
 const x=r?.raw;if(!x||x.attempt!==row.attempt||x.source_key!==row.source_key||x.source_url!==row.source_url||x.article_id!==row.article_id)return null;
 const at=Number(x.result?.date)*1000;if(!Number.isFinite(at)||at>Date.now()+60000||at<Date.now()-172800000)return null;
 const prepared=await packet(env,x,x.manifest,at);if(prepared.state!=='prepared'||prepared.transport.method!==x.method)return null;
 const receipt=await verifyReceipt(prepared,x.result,async id=>tg(env,'getFile',JSON.stringify({file_id:id})));if(!receipt)return null;
 const article=projectArticle(prepared.article,receipt);return {attempt:row.attempt,receipt,article};
}


async function repairRegionalEditorial(sql,env){
 const [row]=await sql`select * from midan_dispatch.claim_editorial_repair_v2()`;
 if(!row?.mid)return null;
 const mid=Number(row.mid),draft=row.draft,video=draft.editorialRepairMedia==='video';let state='unverified',reason='unknown',at=null,media=null,mediaError=null;
 try{
  const prepared=prepare({source_key:draft.sourceKey,source_url:draft.sourceUrl,rights_basis:'original_summary',article_draft:JSON.stringify(draft)},{requireRegionalPhotos:true},Date.parse(draft.publishedAt));
  if(prepared.state!=='prepared'||prepared.transport.method!=='sendMessage'||typeof prepared.transport.body!=='string')throw Error('editorial_invalid');
  const body=JSON.parse(prepared.transport.body);delete body.allow_paid_broadcast;body.message_id=mid;
  if(video){body.caption=body.text;delete body.text;delete body.link_preview_options;}
  const result=await tg(env,video?'editMessageCaption':'editMessageText',JSON.stringify(body),{'content-type':'application/json'},22000);
  const sameChat=String(result.chat?.id)==='-1004321446340'&&result.chat?.type==='channel'&&String(result.chat?.username).toLowerCase()==='maydan_alkhabar';
  const display=video?result.caption:result.text;
  const proof=video?Boolean(result.video&&typeof display==='string'&&display.includes(prepared.article.fullText)&&prepared.tags.every(t=>display.includes(t))):await verifyReceipt(prepared,result);
  if(result.message_id===mid&&sameChat&&proof&&typeof display==='string'&&display.includes(prepared.article.title)&&Number.isSafeInteger(result.edit_date)){
   at=new Date(result.edit_date*1000).toISOString();state='confirmed';reason=null;
   if(video){try{
    const v=result.video;
    if(!/^[A-Za-z0-9_-]{20,300}$/.test(v.file_id||'')||!/^[A-Za-z0-9_-]{1,120}$/.test(v.file_unique_id||'')||!Number.isSafeInteger(v.file_size)||v.file_size<64||v.file_size>20971520)throw Error('video_file_limit');
    const f=await tg(env,'getFile',JSON.stringify({file_id:v.file_id}));
    if(f.file_unique_id!==v.file_unique_id||f.file_size!==v.file_size||typeof f.file_path!=='string'||f.file_path.length>512||!f.file_path.split('/').every(x=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/.test(x)))throw Error('video_file_mismatch');
    const file=await fetch('https://api.telegram.org/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+f.file_path,{redirect:'manual',signal:AbortSignal.timeout(25000)});
    if(!file.ok||!file.body||Number(file.headers.get('content-length'))!==v.file_size){await file.body?.cancel();throw Error('video_download_unavailable');}
    const bytes=await file.arrayBuffer();if(bytes.byteLength!==v.file_size||String.fromCharCode(...new Uint8Array(bytes).slice(4,8))!=='ftyp')throw Error('video_invalid_mp4');
    media={file_id:v.file_id,file_unique_id:v.file_unique_id,file_size:v.file_size,mime_type:'video/mp4',sha256:await sha(bytes)};
   }catch(e){const m=String(e?.message||'');mediaError=/^video_[a-z_]+$/.test(m)?m:'video_verification_unavailable';}}
  }else reason='receipt_mismatch';
 }catch(e){if(e?.definiteReject===true){state=e.httpStatus===429?'retry':'rejected';reason='telegram_http_'+e.httpStatus;}else {reason=String(e?.message||'')==='editorial_invalid'?'editorial_invalid':transportErrorCategory(e);state=reason==='editorial_invalid'?'rejected':'unverified';}}
 const [saved]=await sql`select midan_dispatch.finish_editorial_video_repair_v2(${mid}::bigint,${state}::text,${reason}::text,${at}::timestamptz,${sql.json(media)}::jsonb,${mediaError}::text) as confirmed`;
 return {state:saved?.confirmed===true?'confirmed':state,mid,videoReady:!!media};
}


export async function prepareObservedOwnerPhotos(env,snapshot){
 if(env.LIVE_SEND!=='1'||env.LEGACY_NEWS_DISABLED!=='1'||!env.SENDER_DB||!env.STAGED_MEDIA||!env.REGIONAL_CARD_RENDERER)return {state:'unavailable'};
 const now=Date.now(),rows=(await snapshot).filter(r=>r&&Number.isSafeInteger(r.id)&&r.id>19&&!r.unsupported&&r.video===false&&Array.isArray(r.pics)&&r.pics.length>=1&&r.pics.length<=30&&typeof r.body==='string'&&r.body.trim()===r.body&&r.body.length>0&&r.body.length<=30000&&Number.isFinite(Date.parse(r.at))&&Date.parse(r.at)>=now-21600000&&Date.parse(r.at)<=now+60000).sort((a,b)=>b.id-a.id);
 if(!rows.length)return {state:'idle'};
 const sql=db(env);
 try{
  for(const r of rows){
   const lease=crypto.randomUUID();
   const [claim]=await sql`select midan_dispatch.claim_owner_photo_prepare_v2(${r.id}::bigint,${lease}::uuid) as ok`;
   if(claim?.ok!==true)continue;
   let state='retry',detail='prepare_failed';
   try{
    const title=ownerHeadline(r.body,170),refs=r.pics,key='private-source99:'+r.id;
    const cards=await renderRegionalCards(env,{title,fullText:r.body.length<=450?r.body:'',source:'خاص بميدان الخبر',publishedAt:r.at,sourceUrl:'https://t.me/Private_Source99/'+r.id,regionalPhotoRefs:refs});
    if(cards.length!==refs.length||cards.some(x=>!hex.test(x?.sha256||'')))throw Error('album_incomplete');
    const [v]=await sql`select midan_dispatch.register_observed_owner_photos_v2(${r.id}::bigint,${r.at}::timestamptz,${r.body},${title},${await sha(new TextEncoder().encode(r.body))},${sql.json(refs)}::jsonb,${sql.json(cards.map(x=>x.sha256))}::jsonb) as state`;
    detail=String(v?.state||'unconfirmed');if(['queued','already_prepared'].includes(detail)){state='queued';return {state,sourceKey:key,photos:refs.length}}if(['known','existing_job'].includes(detail))state='known';
   }catch(e){const m=String(e?.message||'');detail=/^[a-z0-9_]{3,80}$/.test(m)?m:'prepare_failed';}
   finally{await sql`select midan_dispatch.finish_owner_photo_prepare_v2(${r.id}::bigint,${lease}::uuid,${state},${detail})`;}
   return {state,mid:r.id,reason:detail};
  }
  return {state:'idle'};
 }finally{await sql.end({timeout:1}).catch(()=>{})}
}
