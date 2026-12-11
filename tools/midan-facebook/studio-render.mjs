// Isolated Studio renderer for confirmed text news. No public image URL or fallback text submission.
import {DeliveryError,uploadWoop,uploadBuffer} from './facebook-delivery.mjs';
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b));
const TEMPLATE='studio-cairo-4x5-attribution-v2';
export function requiresStudio(j){
 return !!j&&j.confirmed===true&&j.kind==='news'&&j.hasVideo!==true&&!/video|reel|mixed/i.test(String(j.mediaKind||''))&&j.imageExpected!==true&&Array.isArray(j.images)&&j.images.length===0&&typeof j.text==='string'&&!!j.text.trim();
}
// Preserve the approved editorial heading; the news outlet is never inferred as speaker.
const clean=v=>String(v||'').trim();
const comparable=v=>clean(v).normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/[،,:：.!؟؛]/g,' ').replace(/\s+/g,' ').trim();
const begins=(body,head)=>{const a=comparable(body),b=comparable(head);return !!b&&(a===b||a.startsWith(b+' '))};
function sourceOnly(s){
 // Conservative noun-phrase rules for stand-alone approved headings, not news events.
 if(!s||s.length>110||/[\n:：.!؟؛،]/.test(s))return false;
 if(!/^(?:(?:ال)?(?:قائد|وزير|رئيس|مدير|متحدث|ناطق|عضو|محافظ|سفير|نائب|مستشار|أمين|عميد|لواء|عقيد|فريق)|وزارة|قيادة|رئاسة|وكالة|هيئة|مديرية|محافظة|مجلس|مكتب|لجنة|البيت الأبيض)(?:\s|$)/u.test(s))return false;
 return !/(?:^|\s)(?:يعلن|تعلن|أعلن|أعلنت|قال|قالت|يقول|تقول|أكد|أكدت|يؤكد|تؤكد|صرح|صرحت|يصرح|أوضح|أوضحت|يوضح|توضح|يبحث|تبحث|بحث|بحثت|يلتقي|تلتقي|التقى|استقبل|يستقبل|تستقبل|يتقدم|تتقدم|قدم|قدمت|يحذر|تحذر|حذر|حذرت|ينفي|تنفي|نفى|نفت|يشارك|تشارك|شارك|شاركت|يدعو|تدعو|دعا|دعت|يزور|تزور|وصل|يصل|يغادر|غادر|يجري|تجري|أجرى|تلقى|يتلقى|تتلقى|يعزي|تعزي|يعرب|تعرب|يطالب|تطالب|طالب|طالبت|قررت|يقرر|تقرر|يكشف|تكشف|كشف|كشفت|يتحدث|تتحدث|يتابع|تتابع|يتفقد|تفقد|تبدأ|يبدأ|تطلق|يطلق|تفتتح|يفتتح|يفيد|تفيد|عن|بعد|خلال|بشأن|حول)(?:\s|$)/u.test(s);
}
function splitAttribution(value,allowStandalone=true){
 const s=clean(value),m=s.match(/^([^:\n：]{3,110})[:：]\s*([\s\S]*)$/u);
 if(m&&sourceOnly(clean(m[1])))return {source:clean(m[1]),rest:clean(m[2])};
 if(allowStandalone&&sourceOnly(s))return {source:s,rest:''};
 return {source:'',rest:s};
}
export function editorialText(job){
 const original=clean(job.studioText||job.text),title=clean(job.studioTitle);
 const head=splitAttribution(title),body=splitAttribution(original,false);
 // An explicit attribution already present in the body takes precedence.
 const speaker=body.source||head.source;
 const content=body.source?body.rest:original;
 const already=title&&begins(original,title);
 const sameSpeaker=body.source&&head.source&&comparable(body.source)===comparable(head.source);
 const caption=!title||already||(sameSpeaker&&(!head.rest||begins(content,head.rest)))?original:[head.source&&!head.rest?head.source+':':title,original].filter(Boolean).join('\n\n');
 return {speaker,content,caption,title,headline:head.source?head.rest:title};
}
export function studioInput(job){
 if(!requiresStudio(job))throw new DeliveryError('studio_input');
 const x=editorialText(job);
 // The existing renderer splits this explicit first-line attribution into its
 // dedicated golden source field; no change to native design or service contract.
 const withSource=body=>x.speaker?x.speaker+':\n\n'+body:body;
 let text=withSource(x.content);
 if(!x.speaker&&x.title&&!begins(x.content,x.title)&&x.title!==x.content&&x.title.length+x.content.length+2<=850)text=x.title+'\n\n'+x.content;
 if(text.length>850){
   if(x.headline&&comparable(x.headline)!==comparable(x.speaker))text=withSource(x.headline);
   // A speaker-only heading is not a headline: never replace the news with it.
   else if(x.speaker)text=withSource(x.content);
 }
 if(!x.content||!text||text.length>(x.speaker?5000:850)||text===x.speaker+':\n\n')throw new DeliveryError('studio_text_overflow');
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
