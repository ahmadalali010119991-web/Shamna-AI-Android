import {completeHeadline} from './editorial-headline.mjs';
import {directPhotoForApproval} from './owner-direct.mjs';
export function ownerPhotoUrl(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.href.length<2048&&/^(?:[a-z0-9-]+\.)*(?:telesco\.pe|telegram-cdn\.org)$/i.test(u.hostname)&&u.pathname!=='/'?u.href:null}catch{return null}}
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
function validMixedVideo(raw){return typeof raw==='string'&&ownerPhotoUrl(raw)===raw&&new URL(raw).pathname.toLowerCase().endsWith('.mp4')}
export function ownerPhotoShape(a){return a?.ownerPhoto===true&&((a.sourceMediaKind==='photo'&&a.hasOriginalVideo===false&&!a.ownerMixed)||(a.sourceMediaKind==='mixed'&&a.ownerMixed===true&&a.hasOriginalVideo===true&&a.ownerVideo===true&&validMixedVideo(a.ownerVideoSource)))&&!a.videoUrl&&/^[a-f0-9]{64}$/.test(a.ownerBodySha256)&&Array.isArray(a.images)&&a.images.length>=1&&a.images.length<=30&&new Set(a.images).size===a.images.length&&a.images.every(x=>typeof x==='string'&&ownerPhotoUrl(x)===x)}
async function snapshotMatches(env,a){
 if(!ownerPhotoShape(a)||a.sourceId!=='private-source99'||a.source!=='خاص بميدان الخبر'||!/^private-source99-[1-9]\d{0,11}$/.test(a.id))return false;
 const mid=Number(a.id.split('-').pop());
 if(a.sourceKey!=='private-source99:'+mid||a.sourceUrl!=='https://t.me/Private_Source99/'+mid)return false;
 const r=await env.DB.prepare("SELECT body_text,body_sha256,images_json,source_published_at,video_required,videos_json FROM midan_private_source_observations WHERE source_message_id=? AND state='unseen' AND last_seen>=datetime('now','-10 minutes')").bind(mid).first();
 if(!r||r.body_sha256!==a.ownerBodySha256||r.body_text.trim()!==a.fullText||r.source_published_at!==a.publishedAt||await hash(r.body_text)!==r.body_sha256)return false;
 try{if(JSON.stringify(JSON.parse(r.images_json))!==JSON.stringify(a.images))return false;const clips=JSON.parse(r.videos_json);if(a.ownerMixed!==true)return r.video_required===0&&clips.length===0;if(r.video_required!==1||clips.length!==1||!validMixedVideo(clips[0]))return false;if(clips[0]===a.ownerVideoSource)return true;return !!await env.DB.prepare("SELECT 1 FROM midan_owner_prebranded_v1 WHERE source_key=? AND body_sha256=?").bind(a.sourceKey,a.ownerBodySha256).first()}catch{return false}
}
export async function verifyOwnerPhotos(env,a,refs){
 return await snapshotMatches(env,a)&&Array.isArray(refs)&&JSON.stringify(refs)===JSON.stringify(a.images)
}
async function checkPhoto(raw){
 if(ownerPhotoUrl(raw)!==raw)throw Error('photo_url_invalid');
 const r=await fetch(raw,{redirect:'manual',headers:{Range:'bytes=0-65535',Accept:'image/jpeg,image/png,image/webp',Referer:'https://t.me/'},signal:AbortSignal.timeout(10000)});
 const ct=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 if(![200,206].includes(r.status)||!['image/jpeg','image/png','image/webp'].includes(ct)){await r.body?.cancel().catch(()=>{});throw Error('photo_unavailable')}
 const d=await imageHeader(r);
 if(d.mime!==ct||!Number.isInteger(d.width)||!Number.isInteger(d.height)||d.width<400||d.height<250||Math.min(d.width,d.height)<360||Math.max(d.width,d.height)<640||Math.max(d.width,d.height)>20000)throw Error('photo_resolution');
 return d;
}
export async function approveOwnerPhotos(env){
 const db=env.DB;
 const rows=(await db.prepare("SELECT source_message_id,source_published_at,body_text,body_sha256,images_json,video_required,videos_json FROM midan_private_source_observations o WHERE o.state='unseen' AND o.source_message_id>19 AND ((o.video_required=0 AND json_array_length(o.videos_json)=0) OR (o.video_required=1 AND json_array_length(o.videos_json)=1)) AND json_array_length(o.images_json) BETWEEN 1 AND 30 AND julianday(o.source_published_at) BETWEEN julianday('now','-6 hours') AND julianday('now','+1 minute') AND o.last_seen>=datetime('now','-10 minutes') AND NOT EXISTS(SELECT 1 FROM news_release_approvals a WHERE a.source_key='private-source99:'||o.source_message_id) ORDER BY source_message_id LIMIT 1").all()).results;
 let n=0;
 for(const r of rows){
  try{
   const text=String(r.body_text||'').trim();if(!text||text.length>30000||await hash(r.body_text)!==r.body_sha256)continue;
   const mid=r.source_message_id,key='private-source99:'+mid,id='private-source99-'+mid,sourceUrl='https://t.me/Private_Source99/'+mid,first=text.split(/\r?\n/).find(x=>x.trim())?.trim()||'خبر';
   const title=completeHeadline(text);if(!title)continue;
   const images=JSON.parse(r.images_json),a={id,sourceKey:key,sourceUrl,sourceId:'private-source99',source:'خاص بميدان الخبر',title,fullText:text,publishedAt:r.source_published_at,priority:'high',category:'local',verification:'source_report',editorialApproved:true,isOfficialDecision:false,mediaRightsVerified:true,sourceMediaKind:'photo',cardDesign:'album-v3',ownerPhoto:true,ownerBodySha256:r.body_sha256,images,hasOriginalVideo:false};
   if(r.video_required===1){const clips=JSON.parse(r.videos_json);if(clips.length!==1||!validMixedVideo(clips[0]))continue;Object.assign(a,{sourceMediaKind:'mixed',ownerMixed:true,ownerVideo:true,ownerVideoSource:clips[0],hasOriginalVideo:true});}
   if(!ownerPhotoShape(a)||new TextEncoder().encode(title+text).length>30000)continue;
   // Validate every source image. Never substitute a partial album or a title-only card.
   const dimensions=[];for(let i=0;i<images.length;i++){try{dimensions.push(await checkPhoto(images[i]))}catch(e){const r=await directPhotoForApproval(env,a,i);if(!r.ok||r.headers.get('x-midan-media-state')!=='direct-owner-photo'){await r.body?.cancel();throw e}const d=await imageHeader(r);if(d.mime!==r.headers.get('content-type')||!Number.isInteger(d.width)||!Number.isInteger(d.height)||d.width<400||d.height<250||Math.min(d.width,d.height)<360||Math.max(d.width,d.height)<640||Math.max(d.width,d.height)>20000)throw Error('photo_resolution');dimensions.push(d)}}
   if(!await snapshotMatches(env,a))continue;
   const guard="EXISTS(SELECT 1 FROM midan_private_source_observations WHERE source_message_id=? AND state='unseen' AND body_sha256=? AND images_json=? AND video_required=? AND videos_json=? AND last_seen>=datetime('now','-10 minutes')) AND NOT EXISTS(SELECT 1 FROM news_release_approvals WHERE source_key=?)",args=[mid,r.body_sha256,r.images_json,r.video_required,r.videos_json,key];
   const statements=[db.prepare("DELETE FROM source_photo_references WHERE source_key=? AND "+guard).bind(key,...args)];
   for(let i=0;i<images.length;i++)statements.push(db.prepare("INSERT INTO source_photo_references(source_key,source_url,photo_url,position,width,height,verified_at) SELECT ?,?,?,?,?,?,CURRENT_TIMESTAMP WHERE "+guard).bind(key,sourceUrl,images[i],i,dimensions[i].width,dimensions[i].height,...args));
   const body=JSON.stringify(a);
   statements.push(db.prepare("INSERT INTO news_release_approvals(approval_id,source_key,source_url,article_draft,draft_sha256,rights_basis,rights_evidence,editorial_evidence,design_evidence) SELECT ?,?,?,?,?,'owned',?,?,? WHERE "+guard+" AND (SELECT count(*) FROM source_photo_references WHERE source_key=? AND source_url=?)=? AND NOT EXISTS(SELECT 1 FROM articles INDEXED BY idx_midan_article_id_v1 WHERE json_extract(body,'$.id')=?) AND NOT EXISTS(SELECT 1 FROM articles INDEXED BY idx_midan_article_sourcekey_v1 WHERE json_extract(body,'$.sourceKey')=?) AND NOT EXISTS(SELECT 1 FROM channel_tombstones INDEXED BY idx_midan_tombstone_article_v1 WHERE article_id=?) AND NOT EXISTS(SELECT 1 FROM channel_tombstones WHERE lower(source_url)=lower(?)) ON CONFLICT DO NOTHING").bind('owner-photo-'+mid,key,sourceUrl,body,await hash(body),'Owner-authorized special-source material; publication subject to rights to the supplied media.','Exact source text and ordered source photo references verified; no invented location.','Every original photo must appear in a verified branded card before dispatch.',...args,key,sourceUrl,images.length,id,key,id,sourceUrl));
   await db.batch(statements);
   const saved=await db.prepare("SELECT draft_sha256 FROM news_release_approvals WHERE source_key=?").bind(key).first();if(saved?.draft_sha256===await hash(body))n++;
  }catch{console.log('owner photo validation deferred')}
 }
 return n;
}

function pictureDimensions(b){const v=new DataView(b.buffer,b.byteOffset,b.byteLength),n=b.length;const eq=(i,s)=>i+s.length<=n&&[...s].every((c,j)=>b[i+j]===c.charCodeAt(0));if(n>=24&&b[0]===137&&eq(1,'PNG')&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10&&eq(12,'IHDR'))return {mime:'image/png',width:v.getUint32(16),height:v.getUint32(20)};if(n>=10&&(eq(0,'GIF87a')||eq(0,'GIF89a')))return {mime:'image/gif',width:v.getUint16(6,true),height:v.getUint16(8,true)};if(n>=30&&eq(0,'RIFF')&&eq(8,'WEBP')){if(eq(12,'VP8X'))return {mime:'image/webp',width:1+b[24]+256*b[25]+65536*b[26],height:1+b[27]+256*b[28]+65536*b[29]};if(eq(12,'VP8L')&&b[20]===47){const x=v.getUint32(21,true);return {mime:'image/webp',width:1+(x&16383),height:1+((x>>>14)&16383)}}if(eq(12,'VP8 ')&&b[23]===157&&b[24]===1&&b[25]===42)return {mime:'image/webp',width:v.getUint16(26,true)&16383,height:v.getUint16(28,true)&16383}}if(n>=4&&b[0]===255&&b[1]===216){let i=2;while(i+4<n){if(b[i]!==255)break;while(i<n&&b[i]===255)i++;if(i>=n)break;const marker=b[i++];if(marker===217||marker===218)break;if(marker===1||(marker>=208&&marker<=215))continue;if(i+2>n)break;const len=v.getUint16(i);if(len<2||i+len>n)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&len>=7)return {mime:'image/jpeg',width:v.getUint16(i+5),height:v.getUint16(i+3)};i+=len}}throw Error('unsupported_or_incomplete_image_header')}
async function imageHeader(response){if(!response.body)throw Error('empty_image_body');const reader=response.body.getReader(),out=new Uint8Array(65536);let n=0;try{while(n<out.length){const r=await reader.read();if(r.done)break;const k=Math.min(r.value.length,out.length-n);out.set(r.value.subarray(0,k),n);n+=k;try{return pictureDimensions(out.subarray(0,n))}catch{}}return pictureDimensions(out.subarray(0,n))}finally{try{await reader.cancel()}catch{}}}
