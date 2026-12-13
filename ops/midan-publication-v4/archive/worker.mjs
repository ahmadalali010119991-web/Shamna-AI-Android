import {cleanNews,cleanArticle,showLink} from './publication-policy.mjs';
function midanHideNamedSource(a){
 if(a?.privateSource===true||String(a?.sourceId||'').trim().toLowerCase()==='private-source99'||String(a?.id||'').trim().toLowerCase().startsWith('private-source99-')||String(a?.sourceKey||'').trim().toLowerCase().startsWith('private-source99:'))return true;
 const mid=Number(a?.channelMessageId||0);
 if(Number.isSafeInteger(mid)&&mid>0&&mid<=1860)return false;
 if(typeof a?.hideSourceName==='boolean')return a.hideSourceName;
 const ids=['alkhabour','suhebb0','d24net','euphrats-post','nahermedia','alekhbariahsy'];
 const sid=String(a?.sourceId||'').trim().toLowerCase();
 if(ids.includes(sid))return true;
 if(sid&&sid!=='field-voice')return false;
 const raw=String(a?.sourceUrl||a?.url||'');
 if(raw){try{const u=new URL(raw);if(u.protocol==='https:'&&u.hostname==='t.me'&&!u.username&&!u.password&&!u.port&&/^\/(?:s\/)?(?:alkhabour|suhebb0|sohebb1993|d24net|euphrats_post|nahermedia|alekhbariahsy)\/[1-9]\d*\/?$/i.test(u.pathname))return true;}catch{}}
 const name=String(a?.source||'').normalize('NFC').replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/g,' ').trim();
 return ['شبكة الخابور الإعلامية','صهيب اليعربي','قناة صهيب اليعربي','دير الزور 24','فرات بوست','نهر ميديا','الإخبارية السورية'].includes(name);
}

import {pgRead} from './pg-public-read.mjs';
import {avifDimensions} from './avif-dimensions.mjs';
import {preferAvailableRecovery} from './independent-recovery.mjs';
import {recoverArchivedDetail} from './detail-recovery.mjs';
import {createLocalChanges} from './local-changes.mjs';
import {projectArticleMedia} from './article-media.mjs';
import {createLocalSync} from './local-sync.mjs';
import {newsTags} from './news-tags.mjs';
import assets from './assets.mjs';

const channel = 'https://t.me/maydan_alkhabar';
const oldHosts = new Set(['midan-al-khabar.vercel.app','dallalna-telegram-bridge.vercel.app']);
const cache = 'public, max-age=30, s-maxage=60';
const text = value => typeof value === 'string' ? value : '';
function url(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !oldHosts.has(parsed.hostname)
      ? parsed.href : '';
  } catch { return ''; }
}
function ownerPhotoUrl(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.href.length<2048&&/^(?:[a-z0-9-]+\.)*(?:telesco\.pe|telegram-cdn\.org)$/i.test(u.hostname)&&u.pathname!=='/'?u.href:null}catch{return null}}
function canProxyArticlePhoto(raw){if(ownerPhotoUrl(raw))return true;try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&(/\.(?:jpe?g|png|webp)$/i.test(u.pathname)||u.hostname==='cdn.sananews.sy'&&/\.avif$/i.test(u.pathname))&&((u.hostname==='cdn.sananews.sy'&&/^\/20\d\d\/\d\d\//.test(u.pathname))||(u.hostname==='www.aljazeera.net'&&u.pathname.startsWith('/wp-content/uploads/')))}catch{return false}}
async function articlePhoto(request,env,pathname,params){
 const match=pathname.match(/^\/media\/article-photo\/([1-9][0-9]{0,14})\/([0-9]|[1-3][0-9]|4[0-8])$/);
 if(!match||params.size||request.method!=='GET')return reply({error:'invalid_photo'},400);
 const id=Number(match[1]), index=Number(match[2]);
 const detailUrl=new URL('/api/article',request.url);
 detailUrl.searchParams.set('mid',String(id));
 const detail=await liveDetailRead(new Request(detailUrl,{method:'GET'}),env);
 if(!detail.ok){
  await detail.body?.cancel();
  if(detail.status===404)return reply({error:'not_found'},404);
  return reply({error:'photo_temporarily_unavailable'},503,{'retry-after':'120'});
 }
 const {article: item}=await detail.json();
 if(item?.channelMessageId!==id||!Array.isArray(item.images))return reply({error:'photo_temporarily_unavailable'},503,{'retry-after':'120'});
 const source=item.images[index];
 if(item.sharePhotoUrls?.[index]!==pathname||!source||!canProxyArticlePhoto(source))return reply({error:'not_found'},404);
 return fetchSourcePhoto(source,request.headers.get('x-midan-local-photo')==='1');
}
async function fetchSourcePhoto(src,localProof=false){if(!src||!canProxyArticlePhoto(src))return reply({error:'photo_host_not_supported'},404);try{const u=new URL(src);const sourceReferer=ownerPhotoUrl(src)?'https://t.me/':u.hostname==='cdn.sananews.sy'?'https://sana.sy/':'https://www.aljazeera.net/';const r=await fetch(src,{redirect:'manual',headers:{accept:u.hostname==='cdn.sananews.sy'?'image/jpeg,image/png,image/webp,image/avif':'image/jpeg,image/png,image/webp','User-Agent':'Mozilla/5.0','Referer':sourceReferer},signal:AbortSignal.timeout(12000)});if(!r.ok||!r.body)return reply({error:'photo_unavailable',upstreamStatus:r.status},503);const rawType=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),isAvifPath=u.hostname==='cdn.sananews.sy'&&/\.avif$/i.test(u.pathname),type=isAvifPath&&['application/octet-stream','binary/octet-stream','image/heif','image/heic'].includes(rawType)?'image/avif':rawType,len=Number(r.headers.get('content-length')||0),max=8*1024*1024;if(!(['image/jpeg','image/png','image/webp'].includes(type)||type==='image/avif'&&u.hostname==='cdn.sananews.sy'&&/\.avif$/i.test(u.pathname))||len>max){await r.body.cancel();return reply({error:'photo_format_or_size'},503)}const reader=r.body.getReader(),chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return reply({error:'photo_size'},503)}chunks.push(value)}}finally{reader.releaseLock()}const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}const jpeg=bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255,png=bytes.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v),webp=bytes.length>=16&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';if(type==='image/avif')avifDimensions(bytes);if(!(type==='image/jpeg'&&jpeg||type==='image/png'&&png||type==='image/webp'&&webp||type==='image/avif'))return reply({error:'invalid_photo_bytes'},503);const proofHeaders={};if(localProof){const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');proofHeaders['x-midan-image-sha256']=await sha(bytes);proofHeaders['x-midan-source-sha256']=await sha(new TextEncoder().encode(u.href));proofHeaders['vary']='x-midan-local-photo';}return new Response(bytes,{headers:{'content-type':type,'content-length':String(size),'cache-control':localProof?'no-store':'public,max-age=600','x-content-type-options':'nosniff',...proofHeaders}})}catch{return reply({error:'photo_unavailable'},503)}}

function archivedPhotoRef(raw,a,cid){try{const u=new URL(raw);if(u.origin!=='https://dallalna-telegram-bridge.vercel.app'||u.pathname!=='/api/event'||u.username||u.password||u.hash||u.searchParams.get('rich_media')!==String(cid)||u.searchParams.get('kind')!=='photo'||u.searchParams.get('story')!==a.id||[...u.searchParams.keys()].some(k=>!['rich_media','kind','story','index'].includes(k)||u.searchParams.getAll(k).length!==1))return '';const ix=u.searchParams.get('index')||'0';if(!/^(?:[0-9]|[1-3][0-9]|4[0-8])$/.test(ix)||!Array.isArray(a.images)||!Array.isArray(a.richBlocks)||a.images.length!==a.richBlocks.filter(x=>x?.type==='photo').length||Number(ix)>=a.images.length||raw!==(typeof a.images[Number(ix)]==='string'?a.images[Number(ix)]:a.images[Number(ix)]?.url))return '';return 'https://midan-archive.midan-khabar.workers.dev/media/archived-photo/'+cid+'/'+ix}catch{return ''}}

function article(row, detail = false) {
  const a = cleanArticle(JSON.parse(row.body));
  const privateSource = a.sourceId === 'private-source99';
  const cid = row.channel_message_id;
  const archivedPhoto = url(row.repaired_image) || url(a.imageUrl) || archivedPhotoRef(a.imageUrl,a,cid);
  let sourcePhotos=[];try{sourcePhotos=JSON.parse(row.source_photos||'[]').filter(canProxyArticlePhoto)}catch{}
  const media=projectArticleMedia(a,{archivedPhoto,sourcePhotos,resolve:x=>url(x)||archivedPhotoRef(x,a,cid)});
  const source = privateSource||!showLink(a) ? '' : url(a.sourceUrl || a.url);
  const item = {
    id: text(a.id) || String(cid), channelMessageId: cid, title: text(a.title)||(typeof a.channelExactText==='string'?(media.hasVideo?'فيديو':media.images.length?'صورة':''):''),
    imageUrl: media.photo, sourcePhotoReference: media.sourcePhotoReference, hasVideo: media.hasVideo, channelMediaKind: a.channelMediaKind||'', channelMediaVersion: a.channelMediaVersion||null, channelEditedAt:text(a.channelEditedAt),channelEditUpdateId:Number.isSafeInteger(a.channelEditUpdateId)?a.channelEditUpdateId:null, videoBrandingVerified:media.videoBrandingVerified,videoBrandingApproved:media.videoBrandingApproved,videoBrandingMethod:media.videoBrandingMethod,
    ...(media.hasVideo?{videoUrl:media.brandedVideo,videoPosterUrl:media.videoPosterUrl}:{}),
    country: text(a.country), province: text(a.province), city: text(a.city), category: text(a.category),
    priority: text(a.priority), publishedAt: text(a.publishedAt || a.channelPublishedAt), channelPublishedAt: text(a.channelPublishedAt || a.publishedAt),
    source: privateSource ? '' : midanHideNamedSource({...a,channelMessageId:cid})?'':text(a.source), hideSourceName:privateSource||midanHideNamedSource({...a,channelMessageId:cid}),
    privateSource, verification: text(a.displayVerification || a.verification),
    editorialApproved: a.editorialApproved === true, isOfficialDecision: a.isOfficialDecision === true,
    verifiedForNotification: a.verification === 'verified' && (a.editorialApproved === true || a.isOfficialDecision === true),
  };
  if (!detail) return item;
  item.hashtags=Array.isArray(a.hashtags)&&(typeof a.channelExactText==='string'||a.hashtags[0]==='#ميدان_الخبر')?a.hashtags.filter(x=>typeof x==='string'&&/^#[\p{L}\p{N}_]{1,48}$/u.test(x)).slice(0,8):newsTags(a);
  return {...item,cardDesign:text(a.cardDesign),images:media.images,imageCount:media.originalCount+media.missing,missingImageCount:media.missing,finalCardUrls:media.finalCards,shareImageUrl:media.shareImageUrl,shareImages:media.shareImages,sharePhotoUrls:media.images.map((src,i)=>canProxyArticlePhoto(src)?'/media/article-photo/'+cid+'/'+i:src),
    fullText: typeof a.channelExactText==='string'?text(a.fullText):text(a.fullText).trim()?text(a.fullText):text(a.summary), fullTextRecorded: typeof a.channelExactText==='string'||Boolean(text(a.fullText).trim()), sourceUrl: source,
    videoUrl: media.brandedVideo, channelUrl: channel + '/' + cid};
}
function reply(body, status = 200, headers = {}) {
  return Response.json(body, {status,headers:{'cache-control':status === 200 ? cache : 'no-store', ...headers}});
}
const positive = /^[1-9][0-9]{0,14}$/;
const columns = `a.channel_message_id,a.body,(SELECT r.verified_image_url FROM archive_image_repairs r WHERE r.channel_message_id=a.channel_message_id AND r.source_url=json_extract(a.body,'$.sourceUrl') AND r.original_image_url=json_extract(a.body,'$.imageUrl')) AS repaired_image,(SELECT json_group_array(photo_url) FROM (SELECT photo_url FROM source_photo_references WHERE source_key=json_extract(a.body,'$.sourceKey') AND source_url=json_extract(a.body,'$.sourceUrl') ORDER BY position,photo_url LIMIT 30)) AS source_photos`;
const base = ' FROM articles a WHERE NOT EXISTS (SELECT 1 FROM channel_tombstones t WHERE t.channel_message_id=a.channel_message_id)';
const localSyncHandler=createLocalSync({columns,article});
const localChangesHandler=createLocalChanges({columns,article});

// Pilot-only, bounded GET responses are edge cached. Reconciliation remains opt-in.
async function localSyncReadOnly(request,env,ctx){
 const u=new URL(request.url),p=u.searchParams;
 // Only valid first-page requests and bounded incremental cursors receive cache entries.
 const cacheable=request.method==='GET'&&(u.pathname==='/api/local-news/sync'&&!p.size||u.pathname==='/api/local-news/delta'&&p.size===1&&p.has('after')&&/^(0|[1-9][0-9]{0,14})$/.test(p.get('after')));
 if(!cacheable)return localSyncHandler(request,env);
 const cacheUrl=new URL(u.href);cacheUrl.searchParams.set('_projection','original-media-v3');const key=new Request(cacheUrl.href,{method:'GET'});try{const hit=await caches.default.match(key);if(hit&&hit.ok)return hit}catch{}
 const r=await localSyncHandler(request,env);if(!r.ok)return r;
 const h=new Headers(r.headers);h.set('cache-control','public, max-age=5, s-maxage=15');
 const response=new Response(r.body,{status:r.status,headers:h});try{const task=caches.default.put(key,response.clone()).catch(()=>{});if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);else await task}catch{}return response;
}

const sectionFilters={all:'',world:" AND json_extract(a.body,'$.isWorldNews')=1 AND coalesce(json_extract(a.body,'$.importanceScore'),0)>=55",refugees:" AND json_extract(a.body,'$.isRefugee')=1",voices:" AND (json_extract(a.body,'$.sourceId') IN ('field-voice','suhebb0') OR json_extract(a.body,'$.source') IN ('قناة صهيب اليعربي','صهيب اليعربي'))"};
const officialDownloads={dallalna:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Dallalna-2.apk',shamna:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Shamna-AI-v1.7-Hourly-79-Facts.apk',hasibat:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Hasibat-AlLira-v1.8.26.apk',midan:'https://midan-app-releases.midan-khabar.workers.dev/download/midan'};

const bookBase='https://ftzmeimurgsqzvmcahhs.supabase.co';
const bookNames={'islam-almutab':'الإسلام المتعب','al-islam-la-yatab':'الإسلام لا يتعب'};

const FREE_BOOK_PATH='/media/books/islam-almutab.pdf';
const FREE_BOOK_UPSTREAM='https://raw.githubusercontent.com/ahmadalali010119991-web/Shamna-AI-Android/7d57b4e16dc4bf39dfeedc563dfe9eeb8305a041/midan-restored-books/islam-almutab.pdf';
const FREE_BOOK_BYTES=4600328,FREE_BOOK_HASH='44eaca7c414e3e907c6586bfcaa42a269a8bdbff72f4c0a0111d51e885ac78fb';
async function restoredFreeBook(request,params){if(!['GET','HEAD'].includes(request.method)||[...params.keys()].some(k=>k!=='download'||params.getAll(k).length!==1||params.get(k)!=='1'))return reply({error:'invalid_book_request'},400);return new Response(null,{status:302,headers:{location:FREE_BOOK_UPSTREAM,'cache-control':'no-store','referrer-policy':'no-referrer'}})}

async function bookDownload(env,params){const slug=params.get('book');for(const k of params.keys())if(!['book','format','mode'].includes(k)||params.getAll(k).length!==1)return reply({error:'invalid_book_request'},400);if(!Object.hasOwn(bookNames,slug)||!['','json'].includes(params.get('format')||'')||!['','read'].includes(params.get('mode')||''))return reply({error:'invalid_book'},400);if(slug==='islam-almutab'){const h={'cache-control':'no-store','referrer-policy':'no-referrer'};if(params.get('format')==='json')return reply({url:FREE_BOOK_UPSTREAM,title:bookNames[slug],kind:'pdf',bytes:FREE_BOOK_BYTES,sha256:FREE_BOOK_HASH},200,h);return new Response(null,{status:302,headers:{...h,location:FREE_BOOK_PATH+(params.get('mode')==='read'?'':'?download=1')}})}const noStore={'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff'};const r=await requestLibraryBook(slug);if(r.error)return reply({error:r.error},r.status,noStore);const pdf=r.pdf;if(params.get('mode')==='read')pdf.searchParams.delete('download');else if(!pdf.searchParams.has('download'))pdf.searchParams.set('download',slug+'.pdf');if(params.get('format')==='json')return reply({url:pdf.href,title:bookNames[slug],kind:'pdf'},200,noStore);return new Response(null,{status:302,headers:{...noStore,location:pdf.href}})}

async function requestLibraryBook(slug,fetcher=fetch){
 let response;
 try{response=await fetcher(bookBase+'/functions/v1/book-download',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({slug}),redirect:'manual',signal:AbortSignal.timeout(12000)})}catch{return {error:'book_service_unavailable',status:503}}
 if(response.status===404||response.status===403||response.status===401)return {error:'book_not_available',status:response.status===404?404:403};
 if(!response.ok)return {error:'book_download_unavailable',status:503};
 let pdf;try{const d=await response.json();pdf=new URL(d.url)}catch{return {error:'invalid_book_file',status:503}}
 if(pdf.protocol!=='https:'||pdf.hostname!=='ftzmeimurgsqzvmcahhs.supabase.co'||pdf.username||pdf.password||pdf.port||pdf.hash||!pdf.pathname.startsWith('/storage/v1/object/sign/truth-books/')||!pdf.pathname.toLowerCase().endsWith('.pdf')||!pdf.searchParams.get('token'))return {error:'invalid_book_file',status:503};
 return {pdf};
}


async function savedNews(env,params){const refs=params.getAll('ref');if([...params.keys()].some(k=>k!=='ref')||!refs.length||refs.length>50||refs.some(x=>!x||x.length>240||x.startsWith('m:')&&!/^m:[1-9][0-9]{0,14}$/.test(x)))return reply({error:'invalid_saved_request'},400,{'cache-control':'no-store'});const unique=[...new Set(refs)];const r=await env.DB.prepare('SELECT '+columns+base+" AND EXISTS(SELECT 1 FROM json_each(?) r WHERE (substr(r.value,1,2)='m:' AND CAST(substr(r.value,3) AS INTEGER)=a.channel_message_id) OR (substr(r.value,1,2)<>'m:' AND json_extract(a.body,'$.id')=r.value)) ORDER BY a.channel_message_id DESC LIMIT 250").bind(JSON.stringify(unique)).all();if(r.results.length===250)return reply({error:'saved_batch_too_large'},413,{'cache-control':'no-store'});return reply({articles:r.results.map(x=>article(x))},200,{'cache-control':'no-store'});}

// Public feed revision and repair metadata are shared within an edge location.
// Snapshot bodies are reusable only after a successful metadata comparison.
async function feedMemo(request,name,seconds,read){
 const u=new URL(request.url);u.pathname='/__midan_feed_memo/'+name;u.search='';u.hash='';
 const key=new Request(u.href,{method:'GET'});let hit;
 try{hit=await caches.default.match(key);if(hit&&hit.ok){const j=await hit.json();if(j&&Number.isFinite(j.expires)&&j.expires>Date.now())return j.value}}catch{}
 const value=await read();const ttl=value?.unavailable?120:seconds;
 try{await caches.default.put(key,new Response(JSON.stringify({expires:Date.now()+ttl*1000,value}),{headers:{'content-type':'application/json','cache-control':'public,max-age='+ttl}}))}catch{}
 return value;
}
async function feedMetadata(request,env){
 const state=await feedMemo(request,'revision-v1',10,async()=>{
  try{const r=await env.DB.prepare('SELECT version,updated_at FROM feed_revision WHERE id=1').first();if(!r||!Number.isSafeInteger(r.version))return {unavailable:true};return {version:r.version,updated_at:r.updated_at}}catch{return {unavailable:true}}
 });
 if(!state||state.unavailable)throw Error('feed_revision_unavailable');
 const repair=await feedMemo(request,'repairs-v1',300,async()=>{
  try{return await env.DB.prepare('SELECT count(*) AS n, max(verified_at) AS latest FROM archive_image_repairs').first()}catch{return {unavailable:true}}
 });
 if(!repair||repair.unavailable)throw Error('feed_repairs_unavailable');
 return {revision:state,repair};
}
function feedTag(meta,section,cursor){return '"midan-r6-'+meta.revision.version+'-'+(meta.repair.n??0)+'-'+(Date.parse(meta.repair.latest??'1970-01-01')||0)+'-'+section+'-'+(cursor??'first')+'"'}
function feedRetry(){return reply({error:'temporarily_unavailable'},503,{'cache-control':'no-store','retry-after':'120'})}

async function feed(request, env, params, meta) {
  const section=params.get('section')||'all';if(!Object.hasOwn(sectionFilters,section)||params.getAll('section').length>1)return reply({error:'invalid_section'},400);
  const cursor = params.get('before');
  if (cursor !== null && !positive.test(cursor)) return reply({error:'invalid_cursor'},400);
  if(!meta){try{meta=await feedMetadata(request,env)}catch{return feedRetry()}}
  const revision=meta.revision,tag=feedTag(meta,section,cursor);
  if (request.headers.get('if-none-match') === tag) return new Response(null,{status:304,headers:{etag:tag,'cache-control':cache}});
  const result = await env.DB.prepare('SELECT '+columns+base+sectionFilters[section]+' AND a.channel_message_id < ? ORDER BY a.channel_message_id DESC LIMIT 37')
    .bind(cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER).all();
  const rows = result.results.slice(0,36);
  return reply({archive:true,articles:rows.map(x=>article(x)),next:result.results.length>36?rows.at(-1).channel_message_id:null,
    revision:revision?.version ?? 0, updatedAt:revision?.updated_at ?? null},200,{etag:tag});
}
async function item(env, params) {
  const cid = params.get('mid');
  const id = params.get('id');
  if (cid !== null && !positive.test(cid) || cid === null && (!id || id.length > 240)) return reply({error:'invalid_id'},400);
  const row = await env.DB.prepare('SELECT '+columns+base+
    (cid !== null ? ' AND a.channel_message_id=?' : " AND json_extract(a.body,'$.id')=?")+
    ' ORDER BY a.channel_message_id DESC LIMIT 1').bind(cid !== null ? Number(cid) : id).first();
  return row ? reply({article:article(row,true)},200,{'cache-control':'no-store'}) : reply({error:'not_found'},404);
}
async function searchArchive(env,params){const allowed=new Set(['q','country','category','important','before']);for(const k of params.keys())if(!allowed.has(k)||params.getAll(k).length!==1)return reply({error:'invalid_search'},400);const q=(params.get('q')||'').trim(),country=(params.get('country')||'').trim(),category=(params.get('category')||'').trim(),important=params.get('important')||'',before=params.get('before');if(q.length>80||(q&&q.length<2)||country.length>48||category.length>32||(important&&important!=='1')||(before!==null&&(!positive.test(before)||!Number.isSafeInteger(Number(before)))))return reply({error:'invalid_search'},400);const clauses=['a.channel_message_id < ?'],args=[before?Number(before):Number.MAX_SAFE_INTEGER];if(country){clauses.push("json_extract(a.body,'$.country') = ?");args.push(country)}if(category){clauses.push("json_extract(a.body,'$.category') = ?");args.push(category)}if(important)clauses.push("json_extract(a.body,'$.priority') IN ('high','critical')");if(q){clauses.push("(instr(lower(coalesce(json_extract(a.body,'$.title'),'')),lower(?))>0 OR instr(lower(coalesce(json_extract(a.body,'$.fullText'),json_extract(a.body,'$.summary'),'')),lower(?))>0)");args.push(q,q)}const result=await env.DB.prepare('SELECT '+columns+base+' AND '+clauses.join(' AND ')+' ORDER BY a.channel_message_id DESC LIMIT 25').bind(...args).all();const rows=result.results.slice(0,24);return reply({archive:true,articles:rows.map(x=>article(x)),next:result.results.length>24?rows.at(-1).channel_message_id:null},200,{'cache-control':'public,max-age=30,s-maxage=60'});}

// Cache only validated public first-page feeds. Never cache failures or private data.
async function recoverySnapshotExport(request,env){
 const unavailable=()=>reply({error:'snapshot_unavailable'},503,{'cache-control':'no-store','retry-after':'120'});
 const p=new URL(request.url).searchParams;
 if(request.method!=='GET'||p.size!==1||p.getAll('section').length!==1||!Object.hasOwn(sectionFilters,p.get('section')))return reply({error:'invalid_snapshot_request'},400,{'cache-control':'no-store'});
 if(!env.FEED_SNAPSHOTS)return unavailable();
 try{
  const section=p.get('section'),now=Date.now(),brief=await env.FEED_SNAPSHOTS.get('feed-v1:'+section,'json');
  const valid=brief&&Number.isFinite(brief.capturedAt)&&brief.capturedAt<=now&&now-brief.capturedAt<=21600000&&typeof brief.etag==='string'&&/^"midan-r6-/.test(brief.etag)&&brief.feed?.archive===true&&brief.feed.stale!==true&&Number.isSafeInteger(brief.feed.revision)&&brief.feed.revision>=0&&Array.isArray(brief.feed.articles)&&brief.feed.articles.length<=36&&(section!=='all'||brief.feed.articles.length>0)&&brief.feed.articles.every((a,i)=>a&&Number.isSafeInteger(a.channelMessageId)&&a.channelMessageId>0&&typeof a.id==='string'&&a.id.trim()&&typeof a.title==='string'&&a.title.trim()&&(!i||brief.feed.articles[i-1].channelMessageId>a.channelMessageId));
  if(!valid)return unavailable();
  const body={schema:1,section,capturedAt:brief.capturedAt,etag:brief.etag,feed:brief.feed};
  if(section==='all'){
   const detail=await env.FEED_SNAPSHOTS.get('detail-v1:recent','json');
   if(detail&&detail.revision===brief.feed.revision&&detail.etag===brief.etag&&Number.isFinite(detail.capturedAt)&&detail.capturedAt<=now&&now-detail.capturedAt<=21600000&&detail.sync?.schema===1&&detail.sync.retentionHours===48&&Array.isArray(detail.sync.articles)&&detail.sync.articles.length<=40&&detail.sync.articles.every(a=>a&&Number.isSafeInteger(a.channelMessageId)&&typeof a.id==='string'&&typeof a.title==='string'&&typeof a.fullText==='string'&&Array.isArray(a.images)))body.detail={capturedAt:detail.capturedAt,etag:detail.etag,revision:detail.revision,sync:detail.sync};
  }
  let data=JSON.stringify(body);if(new TextEncoder().encode(data).length>4*1024*1024){delete body.detail;data=JSON.stringify(body);}
  if(new TextEncoder().encode(data).length>4*1024*1024)return unavailable();
  return new Response(data,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'public,max-age=15','x-content-type-options':'nosniff','x-midan-snapshot-at':new Date(brief.capturedAt).toISOString(),'x-midan-snapshot-export':'1'}});
 }catch{return unavailable()}
}

async function cachedFirstFeed(request,env,params,ctx){
 if(request.method!=='GET'||params.has('before')||[...params.keys()].some(k=>k!=='section')||params.getAll('section').length>1)return feed(request,env,params);
 const section=params.get('section')||'all';if(!Object.hasOwn(sectionFilters,section))return feed(request,env,params);
 const u=new URL(request.url);u.search='';u.searchParams.set('section',section);u.searchParams.set('_projection','original-media-v4');
 const key=new Request(u.href,{method:'GET'});let hit;
 try{hit=await caches.default.match(key)}catch{}
 const stale=async()=>{
  const now=Date.now(),maxAge=86400000;
  const valid=(feed)=>feed?.archive===true&&Number.isSafeInteger(feed.revision)&&feed.revision>=0&&Array.isArray(feed.articles)&&feed.articles.length<=36&&(section!=='all'||feed.articles.length>0)&&feed.articles.every((a,i)=>a&&Number.isSafeInteger(a.channelMessageId)&&a.channelMessageId>0&&typeof a.id==='string'&&a.id.trim()&&typeof a.title==='string'&&a.title.trim()&&(!i||feed.articles[i-1].channelMessageId>a.channelMessageId));
  const candidates=[];
  const add=(feed,at)=>{if(valid(feed)&&Number.isFinite(at)&&at<=now&&now-at<=maxAge)candidates.push({feed,at})};
  const addResponse=async(r)=>{if(!r||r.status!==200)return;try{const f=await r.clone().json();const at=Date.parse(r.headers.get('x-midan-snapshot-at')||r.headers.get('x-midan-captured-at')||f.snapshotAt||f.updatedAt||'');add(f,at)}catch{}};
  await addResponse(hit);
  try{
   if(env.FEED_SNAPSHOTS){
    const backup=new URL(key.url);backup.searchParams.set('_projection','durable-stale-v2');const backupKey=new Request(backup.href);
    let cached;try{cached=await caches.default.match(backupKey)}catch{}
    await addResponse(cached);
    const checked=Number(cached?.headers.get('x-midan-checked-at'));
    if(!cached||!Number.isFinite(checked)||checked>now||now-checked>10000){
     try{const x=await env.FEED_SNAPSHOTS.get('feed-v1:'+section,'json');if(x&&typeof x.etag==='string'&&x.etag.startsWith('"midan-r6-'))add(x.feed,x.capturedAt)}catch{}
     if(candidates.length){
      candidates.sort((a,b)=>b.feed.revision-a.feed.revision||b.at-a.at);
      const best=candidates[0],at=new Date(best.at).toISOString();
      const saved=Response.json({...best.feed,stale:true,snapshotAt:at},{headers:{'cache-control':'public,max-age=10','x-midan-feed-stale':'1','x-midan-snapshot-at':at,'x-midan-checked-at':String(now),'retry-after':'120'}});
      try{const task=caches.default.put(backupKey,saved).catch(()=>{});if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);else await task}catch{}
     }
    }
   }
  }catch{}
  candidates.sort((a,b)=>b.feed.revision-a.feed.revision||b.at-a.at);
  if(!candidates.length)return feedRetry();
  const best=candidates[0],at=new Date(best.at).toISOString();
  return Response.json({...best.feed,stale:true,snapshotAt:at},{headers:{'cache-control':'no-store','x-midan-feed-stale':'1','x-midan-snapshot-at':at,'retry-after':'120'}});
 };
 let meta;try{meta=await feedMetadata(request,env)}catch{return stale()}
 const tag=feedTag(meta,section,null),publicCache='public, max-age=5, s-maxage=10';
 if(request.headers.get('if-none-match')===tag)return new Response(null,{status:304,headers:{etag:tag,'cache-control':publicCache}});
 const outgoing=r=>{const h=new Headers(r.headers);h.set('cache-control',publicCache);return new Response(r.body,{status:200,headers:h})};
 if(hit&&hit.status===200&&hit.headers.get('etag')===tag)return outgoing(hit);
 let r;try{r=await feed(key,env,params,meta)}catch{return stale()}
 if(r.status===503)return stale();
 if(!r.ok||r.status!==200)return r;
 // Internal snapshot survives the polling interval; no stale snapshot is returned
 // unless the current revision and repair signature have been checked.
 const h=new Headers(r.headers);h.set('cache-control','public,max-age=21600');h.set('x-midan-captured-at',new Date().toISOString());
 const saved=new Response(r.body,{status:200,headers:h});
 try{const task=caches.default.put(key,saved.clone()).catch(()=>{});if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);else await task}catch{}
 return outgoing(saved);
}

// Content-addressed public cards: cache only already verified, complete image bytes.
// Never cache private videos, source previews, missing cards or errors.
async function cachedVerifiedCard(request,env,ctx,sha,kind){
 const key=new Request(new URL(request.url).origin+'/media/'+(kind==='jpeg'?'final-cards/':'title-cards/')+sha+(kind==='jpeg'?'.jpg':'.png'),{method:'GET'});
 const expectedTag='"'+sha+'"',mime='image/'+(kind==='jpeg'?'jpeg':'png');
 const valid=r=>r&&r.status===200&&r.headers.get('etag')===expectedTag&&r.headers.get('content-type')===mime;
 const respond=r=>{
   if(request.headers.get('if-none-match')===expectedTag)return new Response(null,{status:304,headers:{etag:expectedTag,'cache-control':'public, max-age=86400, immutable'}});
   if(request.method==='HEAD')return new Response(null,{status:200,headers:r.headers});
   return r;
 };
 try{const hit=await caches.default.match(key);if(valid(hit))return respond(hit);}catch{}
 const storeKey=(kind==='jpeg'?'official-jpeg-v1:':'official-png-v1:')+sha;
 const verify=async bytes=>{
  if(!(bytes instanceof Uint8Array)||bytes.length<4||bytes.length>(kind==='jpeg'?1350000:5200000))return false;
  if(kind==='jpeg'){if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)return false;}
  else{if(bytes.length<100||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return false;const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(view.getUint32(16)!==1080||view.getUint32(20)!==900)return false;}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');return hash===sha;
 };
 let bytes=null,source='d1',canWarm=false;
 try{if(env.FEED_SNAPSHOTS){const stored=await env.FEED_SNAPSHOTS.get(storeKey,{type:'arrayBuffer'});if(stored&&await verify(new Uint8Array(stored))){bytes=new Uint8Array(stored);source='kv'}else canWarm=true;}}catch{}
 if(!bytes){
  let row;try{row=kind==='jpeg'?await env.DB.prepare('SELECT jpeg_base64 AS data,bytes FROM midan_final_cards WHERE sha256=?').bind(sha).first():await env.DB.prepare('SELECT png_base64 AS data,bytes FROM hosted_title_cards WHERE sha256=? AND visual_verified=1').bind(sha).first();}catch{return reply({error:'card_temporarily_unavailable'},503,{'cache-control':'no-store','retry-after':'120'})}
  if(!row)return reply({error:'not_found'},404);
  try{bytes=Uint8Array.from(atob(row.data),c=>c.charCodeAt(0));if(bytes.length!==row.bytes||!await verify(bytes))return reply({error:'invalid_asset'},503);}catch{return reply({error:'invalid_asset'},503);}

 }
 const r=new Response(bytes,{headers:{'content-type':mime,'content-length':String(bytes.length),'cache-control':'public, max-age=86400, immutable','etag':expectedTag,'x-content-type-options':'nosniff','x-midan-card-storage':source}});
 try{const task=caches.default.put(key,r.clone()).catch(()=>{});if(ctx&&typeof ctx.waitUntil==='function')ctx.waitUntil(task);else await task;}catch{}
 return respond(r);
}

export default {
  async fetch(request, env, ctx) {
    const requestUrl=new URL(request.url);
    const {pathname,searchParams}=requestUrl;
    const userAgent=request.headers.get('user-agent')||'';
    const appClient=/\bMidanAlKhabarApp\/[0-9][0-9A-Za-z._-]{0,31}\b/.test(userAgent);
    const isInternal=requestUrl.hostname==='archive.internal';
    const isTelegramHook=pathname==='/hooks/telegram/channel-updates'&&request.method==='POST';
    const isAppLinkAssociation=pathname==='/.well-known/assetlinks.json'&&['GET','HEAD'].includes(request.method);
    if(!isInternal&&!isTelegramHook&&!isAppLinkAssociation&&!appClient){
      const html='<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>ميدان الخبر — افتح عبر التطبيق</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#06142b;color:#f5f7fb;font:18px system-ui,sans-serif}.card{width:min(90%,420px);box-sizing:border-box;padding:28px;border:1px solid #263d60;border-radius:20px;background:#0b1c36;text-align:center}h1{font-size:25px}p{line-height:1.8;color:#c5d1e2}.button{display:block;margin:14px 0;padding:13px;border-radius:12px;background:#e8ae36;color:#07152b;text-decoration:none;font-weight:700}.secondary{background:#183253;color:#fff}</style><main class="card"><h1>ميدان الخبر</h1><p>لمتابعة الأخبار وفتح الروابط، استخدم تطبيق ميدان الخبر.</p><a class="button" href="https://midan-archive.midan-khabar.workers.dev/open.html">فتح الخبر في التطبيق</a><a class="button secondary" href="https://release-center-production.up.railway.app/download/midan">تحميل التطبيق</a></main></html>';
      return new Response(request.method==='HEAD'?null:html,{status:200,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
    }
    if(pathname.startsWith('/media/rijal-fajr-original/')){
      const m=pathname.match(/^\/media\/rijal-fajr-original\/([a-f0-9]{64})\.webp$/);
      const allowed=["259b29cb01a1bea246d1384dd156572a47cc652f0efc350a7a8ace079830ae1e","3480a8acf8efe602aa91e96800d5b440d49b79b75bcbb01d4b08106ed88ee1d9","05adc90df94b2f300b6fef667fddda59dadedc7b57d52f6b036f60c294e99267","1da0471e507b377626818d0319d46522cd9453d767cbe436b5acc053fbfda9b6","c20eaebb3811c536ae60e91541a295aee761381712a8bcad66543ea9deccf281","2319fa218b343bd017b9ac7a0abfb1ae5357b476027261d24ff9f73891a09521","367cf99814a42dbc23268a75e0c965280033b6d2d5dce21d0a078868044ad5db","4c9f6cfbd9201c7e97042d8a186ec4140f1c7e1b436a536f01a3374ab57bec92","0605affbc42e1e98a8077853d30a5ba485cc803a322dcd9a11d8e13dbcaa9750","e940d0700ecc608a5a55f44ad4a7891f7a03e2560b80aadb92ca6a16633fd4a5","63f30947b4ecb3338bb6507221088ae6b81fa8aa453798b0062a14d03341b87e"];
      if(!m||!allowed.includes(m[1])||searchParams.size||!['GET','HEAD'].includes(request.method))return new Response(null,{status:404});
      const b=await env.FEED_SNAPSHOTS.get('rijal-fajr-original-v1:'+m[1],{type:'arrayBuffer'});
      if(!b||!b.byteLength||b.byteLength>1000000)return new Response(null,{status:404});
      return new Response(request.method==='HEAD'?null:b,{headers:{'content-type':'image/webp','content-length':String(b.byteLength),'cache-control':'public,max-age=31536000,immutable','etag':'"'+m[1]+'"','x-content-type-options':'nosniff'}});
    }

    if(pathname==='/hooks/telegram/channel-updates'){
      const token=request.headers.get('x-telegram-bot-api-secret-token')||'';
      if(request.method!=='POST'||searchParams.size||!/^[-_A-Za-z0-9]{64}$/.test(token)||!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')||Number(request.headers.get('content-length'))>262144)return new Response(null,{status:404,headers:{'cache-control':'no-store'}});
      try{return await env.PUBLISHER.fetch(new Request('https://publisher.internal/internal/telegram-event',request));}catch{return new Response(null,{status:503,headers:{'cache-control':'no-store'}});}
    }

    if(new URL(request.url).hostname==='archive.internal'&&pathname.startsWith('/internal/pg-read/')){const u=new URL(request.url);u.pathname=pathname.slice('/internal/pg-read'.length);return pgRead(new Request(u,request),env,article);}
    if(new URL(request.url).hostname==='archive.internal'&&pathname.startsWith('/internal/pg-failover/')){const u=new URL(request.url);u.pathname=pathname.slice('/internal/pg-failover'.length);const req=new Request(u,request);const fail=()=>{throw Error('D1_ERROR: 7500 simulated all reads unavailable')};const isolated={DB:{prepare:fail,batch:fail},PG_ARCHIVE_READ:env.PG_ARCHIVE_READ,PG_READ_PRIMARY:'0'};if(u.pathname==='/api/news')return liveNewsRead(req,isolated,ctx,true);if(u.pathname==='/api/article')return liveDetailRead(req,isolated);if(u.pathname==='/api/local-news/changes')return liveChangesRead(req,isolated);if(['/api/local-news/sync','/api/local-news/delta','/api/local-news/reconcile'].includes(u.pathname))return liveLocalRead(req,isolated,ctx,true);return reply({error:'not_found'},404);}
    if (!['GET','HEAD'].includes(request.method)&&!(request.method==='POST'&&pathname==='/api/local-news/reconcile')) return reply({error:'read_only'},405,{allow:'GET, HEAD'});
    try {
      if (pathname === '/health') {
        const r = await env.DB.prepare('SELECT version FROM feed_revision WHERE id=1').first();
        return reply({ok: Boolean(r), service:'midan-web', archive:true, revision:r?.version ?? null},r?200:503,{'cache-control':'no-store'});
      }
      if(pathname.startsWith('/preview/final-card-v3/')){const m=pathname.match(/^\/preview\/final-card-v3\/([a-f0-9]{64})$/);if(!m||searchParams.size)return reply({error:'not_found'},404);const j=await env.DB.prepare("SELECT j.job_key,j.title,j.source_name,j.source_url,j.published_at,j.photo_url,j.position,json_array_length(json_extract(a.article_draft,'$.images')) total,json_extract(a.article_draft,'$.fullText') full_text FROM midan_final_card_jobs j JOIN news_release_approvals a ON a.source_key=j.source_key WHERE j.job_key=? AND j.state IN ('pending','rendering','ready','retry') AND json_extract(a.article_draft,'$.title')=j.title").bind(m[1]).first();if(!j||!Number.isInteger(j.position)||!Number.isInteger(j.total)||j.total<1||j.total>30||j.position<0||j.position>=j.total)return reply({error:'not_found'},404);const data=JSON.stringify({title:j.title,fullText:j.position===0?j.full_text||'':'',position:j.position,total:j.total,source:/^https:\/\/t\.me\/Private_Source99\//i.test(j.source_url)?'':j.source_name,date:j.published_at,sourceUrl:/^https:\/\/t\.me\/Private_Source99\//i.test(j.source_url)?'':j.source_url,photo:j.photo_url?'/media/final-card-source/'+m[1]:'',photoFallback:''}).replace(/</g,'\\u003c');const html='<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden;background:#06142b}canvas{display:block;width:1080px;height:1350px}</style><script id="job" type="application/json">'+data+'</script><script src="/midan-editorial-card-v3.js" defer></script><script src="/final-card-preview-v3.js" defer></script><body></body></html>';return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'"}})}
      if(pathname.startsWith('/preview/final-card-v2/')){const m=pathname.match(/^\/preview\/final-card-v2\/([a-f0-9]{64})$/);if(!m||searchParams.size)return reply({error:'not_found'},404);const j=await env.DB.prepare("SELECT j.job_key,j.title,j.source_name,j.source_url,j.published_at,j.photo_url,json_extract(a.article_draft,'$.fullText') full_text FROM midan_final_card_jobs j JOIN news_release_approvals a ON a.source_key=j.source_key WHERE j.job_key=? AND j.state IN ('pending','rendering','ready','retry') AND json_extract(a.article_draft,'$.title')=j.title").bind(m[1]).first();if(!j)return reply({error:'not_found'},404);const data=JSON.stringify({title:j.title,fullText:j.full_text||'',source:/^https:\/\/t\.me\/Private_Source99\//i.test(j.source_url)?'':j.source_name,date:j.published_at,sourceUrl:/^https:\/\/t\.me\/Private_Source99\//i.test(j.source_url)?'':j.source_url,photo:j.photo_url?'/media/final-card-source/'+m[1]:'',photoFallback:''}).replace(/</g,'\\u003c');const html='<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden;background:#06142b}canvas{display:block;width:1080px;height:1350px}</style><script id="job" type="application/json">'+data+'</script><script src="/midan-editorial-card-v2.js" defer></script><script src="/final-card-preview-v2.js" defer></script><body></body></html>';return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'"}})}
      
      if(pathname.startsWith('/preview/final-card/')){const m=pathname.match(/^\/preview\/final-card\/([a-f0-9]{64})$/);if(!m||searchParams.size)return reply({error:'not_found'},404);const j=await env.DB.prepare("SELECT job_key,title,source_name,source_url,published_at,photo_url FROM midan_final_card_jobs WHERE job_key=? AND state IN ('pending','rendering','ready','retry')").bind(m[1]).first();if(!j)return reply({error:'not_found'},404);const data=JSON.stringify({title:j.title,summary:'',source:/^https:\/\/t\.me\/Private_Source99\//i.test(j.source_url)?'':j.source_name,date:j.published_at,sourceUrl:/^https:\/\/t\.me\/Private_Source99\//i.test(j.source_url)?'':j.source_url,photo:j.photo_url?'/media/final-card-source/'+m[1]:'',photoFallback:''}).replace(/</g,'\\u003c');const html='<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;padding:0;width:1080px;height:1350px;overflow:hidden;background:#06142b}canvas{display:block;width:1080px;height:1350px}</style><script id="job" type="application/json">'+data+'</script><script src="/news-card-studio.js" defer></script><script src="/final-card-preview.js" defer></script><body></body></html>';return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'"}})}
      if(pathname.startsWith('/media/final-card-source/')){const m=pathname.match(/^\/media\/final-card-source\/([a-f0-9]{64})$/);if(!m||searchParams.size||request.method!=='GET')return reply({error:'not_found'},404);const j=await env.DB.prepare("SELECT j.photo_url FROM midan_final_card_jobs j JOIN source_photo_references p ON p.source_key=j.source_key AND p.source_url=j.source_url AND p.photo_url=j.photo_url WHERE j.job_key=? AND j.state IN ('pending','rendering','ready','retry')").bind(m[1]).first();if(!j)return reply({error:'not_found'},404);const primary=await fetchSourcePhoto(j.photo_url);if(primary.ok||!ownerPhotoUrl(j.photo_url)||!env.PUBLISHER)return primary;try{const backup=await env.PUBLISHER.fetch('https://publisher.internal/internal/owner-card-photo/'+m[1]);if(backup.ok&&backup.headers.get('x-midan-media-state')==='direct-owner-photo'){await primary.body?.cancel();return backup}await backup.body?.cancel()}catch{}return primary}
      if(pathname.startsWith('/media/final-cards/')){const m=pathname.match(/^\/media\/final-cards\/([a-f0-9]{64})\.jpg$/);if(!m||searchParams.size)return reply({error:'not_found'},404);return await cachedVerifiedCard(request,env,ctx,m[1],'jpeg')}
      if (pathname.startsWith('/preview/title-card/')) {const m=pathname.match(/^\/preview\/title-card\/([0-9a-f]{64})$/);if(!m||searchParams.size)return reply({error:'not_found'},404);const job=await env.DB.prepare('SELECT title,source_name FROM title_card_render_jobs WHERE title_sha256=?').bind(m[1]).first();if(!job)return reply({error:'not_found'},404);const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const font=job.title.length>145?44:job.title.length>100?50:60;const html='<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><style>*{box-sizing:border-box}body{width:1080px;height:900px;margin:0;background:#06142B;color:#F4F7FC;padding:54px;font-family:Arial,Tahoma,sans-serif}header{height:120px;display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #00BDF5;padding-bottom:24px}header img{width:92px;height:92px;border-radius:18px}header div{font-size:26px;color:#F0BC55}main{height:588px;display:flex;align-items:center;border-right:7px solid #00BDF5;margin:18px 0;padding:36px}h1{margin:0;font-size:'+font+'px;line-height:1.55;overflow-wrap:break-word;max-width:100%}footer{display:flex;justify-content:space-between;align-items:center;height:72px;padding:0 24px;background:#0A2D60;border-radius:13px;font-size:25px}footer span:last-child{direction:ltr;color:#00BDF5}</style><header><img src="/logo-1.webp" alt="شعار ميدان الخبر"><div>أخبار سوريا والعالم</div></header><main><h1>'+esc(job.title)+'</h1></main><footer><span>المصدر: '+esc(job.source_name)+'</span><span>@maydan_alkhabar</span></footer></html>';return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'"}});}
      if (pathname.startsWith('/media/title-cards/')) {const m=pathname.match(/^\/media\/title-cards\/([0-9a-f]{64})\.png$/);if(!m||searchParams.size)return reply({error:'not_found'},404);return await cachedVerifiedCard(request,env,ctx,m[1],'png')}
      if(pathname==='/api/release'){const h={'cache-control':'no-store','x-content-type-options':'nosniff'};if(request.method!=='GET'||searchParams.size!==1||searchParams.getAll('app').length!==1||searchParams.get('app')!=='midan-alkhabar')return reply({error:'invalid_app'},400,h);try{const r=await env.APP_RELEASES.fetch('https://release.internal/api/release?app=midan');if(r.status!==200){await r.body?.cancel();return reply({error:'release_unavailable'},503,h)}const j=await r.json();const u=new URL(j.apkUrl);if(j.packageName!=='com.midanalkhabar.app'||j.certificateSha256!=='079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c'||!Number.isSafeInteger(j.versionCode)||j.versionCode<14||typeof j.versionName!=='string'||!/^[a-f0-9]{64}$/.test(j.sha256||'')||u.protocol!=='https:'||!(u.hostname==='midan-app-releases.midan-khabar.workers.dev'||(u.hostname==='github.com'&&u.pathname.startsWith('/ahmadalali010119991-web/Shamna-AI-Android/releases/download/'))))return reply({error:'release_unavailable'},503,h);return reply(j,200,h);}catch{return reply({error:'release_unavailable'},503,h)}}
      if(pathname===FREE_BOOK_PATH)return restoredFreeBook(request,searchParams);
      if(pathname==='/api/download'&&request.method==='GET'&&searchParams.has('book'))return bookDownload(env,searchParams);
      if(pathname==='/api/download'){if(request.method!=='GET'||searchParams.size!==1||!Object.hasOwn(officialDownloads,searchParams.get('app')))return reply({error:'download_not_available'},404,{'cache-control':'no-store'});return Response.redirect('https://midan-app-releases.midan-khabar.workers.dev/download/'+searchParams.get('app'),302)}
      if(pathname==='/api/video-share'){
       const mid=searchParams.get('mid');
       if(request.method!=='GET'||searchParams.size!==1||!/^[1-9][0-9]{0,7}$/.test(mid||''))return reply({error:'invalid_request'},400);
       return env.PUBLISHER.fetch('https://publisher.internal/internal/original-video-share?mid='+mid);
      }
      if(pathname.startsWith('/media/branded-video/')){
       const match=/^\/media\/branded-video\/([a-f0-9]{64})\.mp4$/.exec(pathname);
       if(request.method!=='GET'||searchParams.size||!match)return reply({error:'not_found'},404);
       return env.PUBLISHER.fetch('https://publisher.internal/internal/original-video-share?sha='+match[1]);
      }
      if(pathname.startsWith('/media/channel-album/')){
       const m=pathname.match(/^\/media\/channel-album\/([1-9][0-9]{0,7})\/([1-9]|[12][0-9]|30)$/),rev=searchParams.get('v');
       if(!m||searchParams.size!==1||!/^[1-9]\d{0,14}$/.test(rev||'')||!['GET','HEAD'].includes(request.method))return reply({error:'not_found'},404);
       const r=await env.PUBLISHER.fetch('https://publisher.internal/archive/channel-album/'+m[1]+'/'+m[2]+'?v='+rev);
       if(request.method!=='HEAD')return r;await r.body?.cancel();return new Response(null,{status:r.status,headers:r.headers});
      }
      if(pathname.startsWith('/media/channel-media/')){
       const m=pathname.match(/^\/media\/channel-media\/([1-9][0-9]{0,7})\/(video|photo)$/);const version=searchParams.get('v'),download=searchParams.get('download')==='1';if(!m||[...searchParams.keys()].some(k=>!['v','download'].includes(k))||searchParams.getAll('v').length>1||searchParams.getAll('download').length>1||(searchParams.has('v')&&!/^\d{1,15}$/.test(version||''))||(searchParams.has('download')&&(!download||m[2]!=='video'))||!['GET','HEAD'].includes(request.method))return reply({error:'not_found'},404);
       const head=request.method==='HEAD',range=head?'bytes=0-0':request.headers.get('range');const r=await env.PUBLISHER.fetch('https://publisher.internal/archive/channel-media/'+m[1]+'/'+m[2]+(searchParams.has('v')?'?v='+searchParams.get('v'):''),{headers:range?{range}:{}});
       if(!head){if(!download||!r.ok)return r;const headers=new Headers(r.headers);headers.set('content-disposition','attachment; filename=midan-'+m[1]+'.mp4');return new Response(r.body,{status:r.status,headers})}await r.body?.cancel();return new Response(null,{status:r.status,headers});
      }
      if(pathname.startsWith('/media/private-video/')){
       const m=pathname.match(/^\/media\/private-video\/([1-9][0-9]{0,14})$/);
       const download=searchParams.size===1&&searchParams.get('download')==='1',head=request.method==='HEAD';
       if(!m||(searchParams.size&&!download)||!['GET','HEAD'].includes(request.method))return reply({error:'not_found'},404);
       const range=head?'bytes=0-0':request.headers.get('range');
       const result=await env.PUBLISHER.fetch('https://publisher.internal/archive/private-video/'+m[1],{headers:range?{range}:{}});
       if(!head&&(!download||!result.ok))return result;
       const headers=new Headers(result.headers);
       if(download&&result.ok)headers.set('content-disposition','attachment; filename="midan-'+m[1]+'.mp4"');
       if(!head)return new Response(result.body,{status:result.status,headers});
       await result.body?.cancel();
       if(result.status!==206)return new Response(null,{status:result.status,headers});
       const full=/^bytes 0-0\/([1-9][0-9]*)$/.exec(headers.get('content-range')||'');
       if(!full)return new Response(null,{status:503,headers:{'cache-control':'no-store'}});
       headers.delete('content-range');headers.set('content-length',full[1]);
       return new Response(null,{status:200,headers});
      }
      if(pathname.startsWith('/media/archived-photo/')){const m=pathname.match(/^\/media\/archived-photo\/([1-9][0-9]{0,14})\/([0-9]|[1-3][0-9]|4[0-8])$/);if(!m||searchParams.size||request.method!=='GET')return reply({error:'not_found'},404);return env.PUBLISHER.fetch('https://publisher.internal/archive/photo/'+m[1]+'/'+m[2])}
      if(pathname.startsWith('/media/article-photo/'))return articlePhoto(request,env,pathname,searchParams);
      if(pathname==='/api/awareness'){if(searchParams.size||request.method!=='GET')return reply({error:'invalid_request'},400);return env.PUBLISHER.fetch('https://publisher.internal/awareness/published')}
      if(pathname.startsWith('/media/awareness-original/')){const m=pathname.match(/^\/media\/awareness-original\/([1-9]|[1-4][0-9]|5[0-3])\.png$/);if(!m||searchParams.size||request.method!=='GET')return reply({error:'not_found'},404);return env.PUBLISHER.fetch('https://publisher.internal/awareness/original/'+m[1])}
      if(pathname.startsWith('/media/awareness/')){const m=pathname.match(/^\/media\/awareness\/([1-9]|[1-4][0-9]|5[0-3])\.png$/);if(!m||searchParams.size||request.method!=='GET')return reply({error:'not_found'},404);return env.PUBLISHER.fetch('https://publisher.internal/awareness/image/'+m[1])}
      if (pathname === '/api/search') return await searchArchive(env,searchParams);
      if(pathname==='/api/saved'&&request.method==='GET')return savedNews(env,searchParams);
      if (pathname==='/api/local-news/changes') return await liveChangesRead(request,env);
      if (['/api/local-news/sync','/api/local-news/delta','/api/local-news/reconcile'].includes(pathname)) return await liveLocalRead(request,env,ctx);
      if(pathname==='/api/recovery-snapshot')return recoverySnapshotExport(request,env);
      if (pathname === '/api/news') return liveNewsRead(request,env,ctx);
      if (pathname === '/api/article') return liveDetailRead(request,env);
      if (pathname === '/api/rates') { if(request.method!=='GET'||searchParams.size) return reply({error:'invalid_rates_request'},400); try { const r=await env.RATES.fetch('https://rates.internal/api/rates'); const j=await r.json(); return reply(j,r.ok?200:503,{'cache-control':'no-store'}); }catch{return reply({publishable:false,quotes:[]},503,{'cache-control':'no-store'});} }
      const path = pathname === '/local-storage-release' ? '/local-storage-release.html' : pathname === '/local-storage-pilot' ? '/local-storage-pilot.html' : pathname === '/search' ? '/search.html' : pathname === '/rates' ? '/rates.html' : ['/', '/open', '/open.html','/story','/story.html','/archive','/archive.html','/index.html'].includes(pathname) ? '/index.html' : pathname;
      const entry = assets[path];
      if (!entry) return reply({error:'not_found'},404);
      const headers = new Headers({'content-type':entry.type,'cache-control':path.endsWith('.html')?'no-cache':'public, max-age=3600',
        'x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin',
        'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; frame-src https://t.me https://www.youtube-nocookie.com; media-src 'self' https:; base-uri 'none'; frame-ancestors 'none'"});
      if(path==='/index.html'||path==='/local-storage-release.html')headers.set('content-security-policy',headers.get('content-security-policy').replace("media-src 'self' https:","media-src 'self' https: blob:")+"; connect-src 'self' wss://ixgdzgkzdacqqwvttylc.supabase.co");
      if(path==='/reader.html')headers.set('content-security-policy',"default-src 'self'; script-src 'self' https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/; worker-src 'self' blob: https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/; connect-src 'self' https://ftzmeimurgsqzvmcahhs.supabase.co https://cdn.jsdelivr.net https://raw.githubusercontent.com; style-src 'self' 'unsafe-inline'; font-src 'self' blob: data:; img-src 'self' blob: data:; base-uri 'none'; frame-ancestors 'none'");if(path==='/reader.html')headers.set('referrer-policy','no-referrer');if(path==='/pilot-offline-sw.js'){headers.set('cache-control','no-store');headers.set('service-worker-allowed','/local-storage-pilot');}if(path==='/release-stage-sw.js'||path==='/release-offline-sw.js'){headers.set('cache-control','no-store');headers.set('service-worker-allowed',path==='/release-stage-sw.js'?'/local-storage-release':'/');}
      return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(entry.data), x=>x.charCodeAt(0)),{headers});
    } catch {
      return reply({error:'temporarily_unavailable'},503);
    }
  }
};

async function pgFallback(request,env,legacy){
 if(legacy.status!==503&&!(legacy.status===200&&legacy.headers.get('x-midan-feed-stale')==='1'))return legacy;
 const candidate=await pgRead(request,env,article);
 if(candidate.status===304){await legacy.body?.cancel();return candidate;}
 if(candidate.status===404&&candidate.headers.get('x-midan-withdrawn')==='1'){await legacy.body?.cancel();return candidate;}
 if(candidate.status!==200){await candidate.body?.cancel();return legacy;}
 if(legacy.status===200){
  try{
   const [old,next]=await Promise.all([legacy.clone().json(),candidate.clone().json()]);
   const oldHead=old.articles?.[0]?.channelMessageId??0,newHead=next.articles?.[0]?.channelMessageId??0;
   const oldTime=Date.parse(old.updatedAt||''),newTime=Date.parse(next.updatedAt||'');
   // The two database revision counters are independent: do not compare them.
   if(newHead<oldHead||newHead===oldHead&&Number.isFinite(oldTime)&&(!Number.isFinite(newTime)||newTime<oldTime)){await candidate.body?.cancel();return legacy;}
  }catch{await candidate.body?.cancel();return legacy;}
 }
 await legacy.body?.cancel();
 const h=new Headers(candidate.headers);h.set('x-midan-read-mode','postgres-fallback');h.set('cache-control','no-store');
 return new Response(candidate.body,{status:200,headers:h});
}
async function liveNewsRead(request,env,ctx,uncached=false){
 if(env.PG_READ_PRIMARY==='1')return pgRead(request,env,article);
 let result;
 try{const p=new URL(request.url).searchParams;result=uncached?await feed(request,env,p):await cachedFirstFeed(request,env,p,ctx);}catch{result=feedRetry();}
 result=await pgFallback(request,env,result);
 if(result.headers.get('x-midan-read-storage')==='postgres')return result;
 return preferAvailableRecovery(request,result);
}
async function liveDetailRead(request,env){
 if(env.PG_READ_PRIMARY==='1')return pgRead(request,env,article);
 try{return await item(env,new URL(request.url).searchParams);}
 catch{
  const fresh=await pgFallback(request,env,feedRetry());
  if(fresh.headers.get('x-midan-read-storage')==='postgres'&&(fresh.status===200||fresh.status===404&&fresh.headers.get('x-midan-withdrawn')==='1'))return fresh;
  await fresh.body?.cancel();
  const result=await recoverArchivedDetail(request,env);return preferAvailableRecovery(request,result);
 }
}
async function liveLocalRead(request,env,ctx,uncached=false){
 if(env.PG_READ_PRIMARY==='1')return pgRead(request,env,article);
 // Clone only the bounded read-only reconciliation payload so fallback can reuse it.
 const secondary=request.method==='POST'?request.clone():request;
 let result;
 try{result=uncached?await localSyncHandler(request,env):await localSyncReadOnly(request,env,ctx);}catch{result=feedRetry();}
 return pgFallback(secondary,env,result);
}

async function liveChangesRead(request,env){if(env.PG_READ_PRIMARY==='1')return pgRead(request,env,article);let result;try{result=await localChangesHandler(request,env)}catch{result=feedRetry()}if(result.status!==503)return result;const alt=await pgRead(request,env,article);if(alt.status===200||alt.status===409){await result.body?.cancel();return alt;}await alt.body?.cancel();return result;}
