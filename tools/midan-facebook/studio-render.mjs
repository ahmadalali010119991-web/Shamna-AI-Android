// Isolated Studio renderer for confirmed text news. No public image URL or fallback text submission.
import {DeliveryError,uploadWoop,uploadBuffer} from './facebook-delivery.mjs';
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b));
const TEMPLATE='studio-cairo-4x5-v1';
export function requiresStudio(j){
 return !!j&&j.confirmed===true&&j.kind==='news'&&j.hasVideo!==true&&!/video|reel|mixed/i.test(String(j.mediaKind||''))&&j.imageExpected!==true&&Array.isArray(j.images)&&j.images.length===0&&typeof j.text==='string'&&!!j.text.trim();
}
export function studioInput(job){
 if(!requiresStudio(job))throw new DeliveryError('studio_input');
 const full=String(job.studioText||job.text).trim(),title=String(job.studioTitle||'').trim();
 // Use the existing editorial headline for a long caption, never automatic truncation.
 const text=full.length<=850?full:title;
 if(!text||text.length>850)throw new DeliveryError('studio_text_overflow');
 return {text,priority:String(job.priority||'normal').slice(0,40)};
}
async function validated(bytes,expected){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<1000||bytes.byteLength>4194304||!/^[a-f0-9]{64}$/.test(expected||''))throw new DeliveryError('studio_image_invalid');
 const a=new Uint8Array(bytes),d=new DataView(bytes);
 if(![137,80,78,71,13,10,26,10].every((v,i)=>a[i]===v)||d.getUint32(8)!==13||d.getUint32(12)!==0x49484452||d.getUint32(16)!==1200||d.getUint32(20)!==1500||d.getUint32(a.length-8)!==0x49454e44||await digest(bytes)!==expected)throw new DeliveryError('studio_image_invalid');
 return {blob:new Blob([bytes],{type:'image/png'}),name:'midan-studio.png',sha256:expected,width:1200,height:1500};
}
export async function renderStudioCard(job,env){
 const input=studioInput(job);
 if(!env.STUDIO_CACHE||!env.RATES_MEDIA)throw new DeliveryError('studio_unconfigured');
 const key=TEMPLATE+':'+await digest(enc.encode(JSON.stringify(input)));
 const cached=await env.STUDIO_CACHE.getWithMetadata(key,{type:'arrayBuffer'});
 if(cached?.value&&cached.metadata?.sha256){
  try{return {...await validated(cached.value,cached.metadata.sha256),key,cached:true}}catch{/* regenerate corrupt cache only */}
 }
 let r;try{r=await env.RATES_MEDIA.fetch(new Request('https://midan-card-preparation.internal/internal/studio/text',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(28000)}))}catch{throw new DeliveryError('studio_temporary')}
 if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='image/png'||r.headers.get('x-card-engine')!=='midan-studio-text-v1'){await r.body?.cancel();throw new DeliveryError('studio_temporary')}
 const sha=r.headers.get('x-card-sha256'),declared=Number(r.headers.get('content-length')||0);
 if(!r.body||declared>4194304){await r.body?.cancel();throw new DeliveryError('studio_image_invalid')}
 const rd=r.body.getReader(),chunks=[];let n=0;
 try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>4194304){await rd.cancel();throw new DeliveryError('studio_image_invalid')}chunks.push(x.value)}}finally{rd.releaseLock()}
 const bytes=await new Blob(chunks).arrayBuffer(),img=await validated(bytes,sha);
 // Cache failure is treated as preparation failure, never as permission to publish text.
 await env.STUDIO_CACHE.put(key,bytes,{expirationTtl:259200,metadata:{sha256:sha}});
 return {...img,key,cached:false};
}
export async function prepareStudioMedia(job,provider,env){
 const image=await renderStudioCard(job,env);
 return [await (provider==='buffer'?uploadBuffer:uploadWoop)(image,env)];
}
export async function studioProbe(sql,env){
 if(env.STUDIO_PROBE!=='1')return;
 const q=(s,p=[])=>sql.unsafe(s,p);
 const c=await q("update midan_facebook.studio_probe set state='running',started_at=now() where id and state='pending' returning id");if(!c.length)return;
 try{
  const [r]=await q("select n.job,s.title from midan_facebook.confirmed_news n left join midan_facebook.studio_news_input s using(message_id) where n.message_id=4104");
  if(!r?.job||!requiresStudio(r.job))throw new DeliveryError('studio_probe_sample');
  const job={...r.job,studioTitle:r.title,studioText:r.job.text};
  const image=await renderStudioCard(job,env);
  await q("update midan_facebook.studio_probe set state='ok',image_sha=$1,width=$2,height=$3,cache_reused=$4,completed_at=now() where id",[image.sha256,image.width,image.height,image.cached]);
 }catch(e){await q("update midan_facebook.studio_probe set state='failed',diagnostic=$1,completed_at=now() where id",[e instanceof DeliveryError?e.kind:'studio_probe_transport'])}
}
