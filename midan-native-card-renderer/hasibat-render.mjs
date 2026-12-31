// Original, checked Hasibat APK renderer adapter. No Telegram or scheduler here.
import {createHash} from 'node:crypto';
import {renderOriginalFx} from './hasibat-browser.mjs';
import {createCanvas,GlobalFonts,loadImage} from '@napi-rs/canvas';
const approvedAssets={
 'app-logo.png':['https://hasibat-web-pilot.hasibat-al-lira-services.workers.dev/original-renderer/app_logo.png','c5f90a8348ccaa3dbf3b30449c480aa832661edeeffb58c4c4401cdf8f96a259',51467],
 'font.ttf':['https://raw.githubusercontent.com/google/fonts/main/ofl/notokufiarabic/NotoKufiArabic%5Bwght%5D.ttf','494f6b61469d7a02a2d63f0fc4930bb007388d8cfe551de5eb98354e100889f3',434204]
};
let pinned=null;
const assets={read(name){const b=pinned?.[name];if(!b)throw Error('assets_not_ready');return b;}};
let pinnedPromise;
async function acquireAssets(fetcher=fetch){
 if(!pinnedPromise)pinnedPromise=Promise.all(Object.entries(approvedAssets).map(async ([name,[url,sha,size]])=>{
  const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(7500)});
  if(!r.ok||!r.body||Number(r.headers.get('content-length')||0)>size)throw Error('original_asset_unavailable');
  const rd=r.body.getReader(),chunks=[];let n=0;try{for(;;){const a=await rd.read();if(a.done)break;if((n+=a.value.length)>size){await rd.cancel();throw Error('original_asset_size');}chunks.push(a.value);}}finally{rd.releaseLock();}
  const b=Buffer.concat(chunks);if(n!==size||createHash('sha256').update(b).digest('hex')!==sha)throw Error('original_asset_integrity');
  return [name,b];
 })).then(xs=>pinned=Object.fromEntries(xs)).catch(e=>{pinnedPromise=null;throw e;});
 return pinnedPromise;
}

const feed={GOLD_KARATS:['24','22','21','18','14']};
function timeLabel(date){
  return new Intl.DateTimeFormat('ar-SY-u-nu-latn',{
    day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',
    hour12:false,timeZone:'Asia/Damascus'
  }).format(date);
}
const price=(()=>{
'use strict';
/**
 * A native Node Canvas port of the application's share-prices.js from
 * Hasibat v1.8.23 (same 1080px dimensions, gradients, cards, labels).
 * Independent input validation is in assets-feed.js; no new pricing formulas.
 */




const LOGO='https://hasibat-al-lira-apk.vercel.app/assets/hasibat-icon-20261108.png';
const AR_FONT='https://raw.githubusercontent.com/google/fonts/main/ofl/notokufiarabic/NotoKufiArabic%5Bwght%5D.ttf';
let initialized,logoPromise;
function valid(n){return Number.isFinite(n)&&n>0}
function format(n,d=2){return Number(n).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:0})}

async function setupFont(){
 if(!initialized)initialized=Promise.resolve().then(()=>{if(!GlobalFonts.register(assets.read('font.ttf'),'HasibatArabic'))throw Error('approved font unavailable');});
 return initialized;
}
async function appLogo(){
 if(!logoPromise)logoPromise=Promise.resolve().then(()=>loadImage(assets.read('app-logo.png')));
 return logoPromise;
}
function rounded(ctx,x,y,w,h,r){
 ctx.beginPath();
 if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);
 else{
  ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
  ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+r);ctx.closePath();
 }
}
function text(ctx,value,x,y,size,color,weight,align='right',maxWidth){
 ctx.save();ctx.direction='ltr';ctx.textAlign=align;
 ctx.textBaseline='middle';ctx.fillStyle=color;
 // Render without maxWidth: napi Canvas occasionally omits RTL strings
 // or paints corrupted oversized glyphs when measuring/re-fitting Arabic.
 const safeWeight=Math.min(900,Math.max(400,Math.round((weight||700)/100)*100));
 ctx.font=safeWeight+' '+size+'px HasibatArabic,Tahoma,Arial,sans-serif';
 ctx.fillText(String(value),x,y);
 ctx.restore();
}
function wrap(ctx,value,maxWidth,size){
 const lines=[];ctx.save();ctx.font='700 '+size+'px HasibatArabic,Tahoma,Arial,sans-serif';
 for(const para of String(value).split(/\r?\n/)){
  const words=para.trim().split(/\s+/).filter(Boolean);
  if(!words.length){lines.push('');continue}
  let current='';
  for(const word of words){
   const next=current?current+' '+word:word;
   if(current&&ctx.measureText(next).width>maxWidth){lines.push(current);current=word}
   else current=next;
  }
  if(current)lines.push(current);
 }
 ctx.restore();return lines;
}
function snapshotGold(data,now=new Date()){
 return {kind:'gold',title:'أسعار الذهب في سوريا',
  subtitle:'سعر الغرام الواحد · شراء ومبيع دون مصنعية',
  created:timeLabel(now),updated:timeLabel(new Date(data.checkedAt)),
  source:'أسعار الذهب المعتمدة في حاسبة الليرة',stale:false,
  rows:feed.GOLD_KARATS.map(k=>({
   key:k,title:'عيار '+k,tag:k+'K',
   buy:data['g'+k].sypBuy,sell:data['g'+k].sypSell,
   usdBuy:data['g'+k].usdBuy,usdSell:data['g'+k].usdSell
  })),
  footnote:'الأسعار استرشادية للغرام وقد تختلف حسب المدينة والمصنعية.'
 }
}
function snapshotFuel(data,usdSell,now=new Date()){
 if(!valid(usdSell))throw Error('Cannot convert actual Syrian fuel prices to USD without current USD quote');
 return {kind:'fuel',title:'أسعار المحروقات في سوريا',
 subtitle:'بنزين 95 و90 · مازوت · الغاز المنزلي',
 created:timeLabel(now),updated:timeLabel(new Date(data.checkedAt)),
 source:data.source==='https://sp-today.com/energy'?'SP Today':'SYPNow (احتياطي)',
 sourceUpdated:data.sourceUpdatedAt,stale:data.stale,
 rows:data.rows.map(row=>({
  title:row.label,tag:row.id==='lpg10kg'?'10 KG':row.id==='diesel'?'DIESEL':row.id==='gasoline95'?'95':'90',
  unit:row.unit,syp:row.newSyp,old:row.newSyp*100,usd:row.newSyp/usdSell
 })),
 footnote:data.stale?'تنبيه: تاريخ السعر قديم أو غير مؤكّد؛ ليست أسعارًا لحظية.':'تاريخ المصدر يحدد سريان الأسعار؛ الدولار قيمة تقريبية.'
 }
}
async function render(snapshot){
 if(!['gold','fuel'].includes(snapshot?.kind))throw Error('Unexpected renderer mode');
 await setupFont();
 const canvas=createCanvas(1080,1);
 const rowH=snapshot.kind==='gold'?212:199;
 const begin=401,end=begin+snapshot.rows.length*rowH,H=end+285;
 canvas.height=H;
 const ctx=canvas.getContext('2d');
 const bg=ctx.createLinearGradient(0,0,0,H);
 bg.addColorStop(0,'#081f17');bg.addColorStop(.56,'#143e2c');bg.addColorStop(1,'#061b12');
 ctx.fillStyle=bg;ctx.fillRect(0,0,1080,H);
 for(let i=0;i<5;i++){ctx.beginPath();ctx.arc(1080,0,140+i*80,0,Math.PI*2);
  ctx.strokeStyle='rgba(237,205,123,'+(0.12-i*.017)+')';ctx.lineWidth=2;ctx.stroke()}
 rounded(ctx,37,31,1006,H-62,33);ctx.strokeStyle='#a58b51';ctx.lineWidth=2;ctx.stroke();
 rounded(ctx,55,49,970,H-99,27);ctx.strokeStyle='rgba(255,228,151,.27)';ctx.lineWidth=1;ctx.stroke();
 ctx.beginPath();ctx.arc(540,125,43,0,Math.PI*2);ctx.fillStyle='#d6b567';ctx.fill();
 text(ctx,'ل',540,127,47,'#0c3022',900,'center');
 const logo=await appLogo();
 if(logo){rounded(ctx,495,80,90,90,19);ctx.save();ctx.clip();ctx.drawImage(logo,495,80,90,90);ctx.restore()}
 text(ctx,'حاسبة الليرة السورية',540,204,49,'#fff7e7',900,'center');
 text(ctx,snapshot.title,540,262,34,'#f0d28d',800,'center');
 text(ctx,snapshot.subtitle,540,306,23,'#d4e4d8',750,'center',920);
 ctx.fillStyle='#c8a45d';ctx.fillRect(112,345,856,2);
 text(ctx,'أسعار موثقة من التطبيق · تاريخ الإنشاء في أسفل الصورة',942,378,20,'#f5dc9e',700,'right');
 snapshot.rows.forEach((r,index)=>{
  const y=begin+index*rowH;
  rounded(ctx,95,y,889,rowH-13,23);ctx.fillStyle=index%2===0?'#174331':'#103a2b';ctx.fill();
  ctx.lineWidth=1.5;ctx.strokeStyle='#6c8b69';ctx.stroke();
  rounded(ctx,836,y+18,119,39,17);ctx.fillStyle='#493c22';ctx.fill();
  text(ctx,r.tag,895,y+40,19,'#ffe2a0',800,'center');
  text(ctx,r.title,803,y+45,29,'#ffffff',850,'right',610);
  if(snapshot.kind==='gold'){
   text(ctx,'الليرة السورية الجديدة',801,y+88,18,'#e6eedb',650,'right');
   text(ctx,'شراء: '+format(r.buy,2)+'  |  مبيع: '+format(r.sell,2),801,y+122,27,'#fef8ea',850,'right',700);
   text(ctx,'بالدولار · شراء: $'+format(r.usdBuy,2)+'  |  مبيع: $'+format(r.usdSell,2),801,y+169,22,'#deeadc',700,'right',710);
  }else{
   text(ctx,'لكل '+r.unit,801,y+86,19,'#e1eedd',650,'right');
   text(ctx,format(r.syp,2)+' ل.س جديدة',800,y+130,37,'#ffffff',900,'right',710);
   const usd=valid(r.usd)?'$'+format(r.usd,2)+' تقريبي':'دولار غير متاح';
   text(ctx,format(r.old,2)+' ل.س قديمة  ·  '+usd,800,y+172,20,'#dfe8dc',700,'right',710);
  }
 });
 const base=end+21;ctx.fillStyle='#c9a45e';ctx.fillRect(105,base,869,2);
 const lines=['وقت إنشاء الصورة: '+snapshot.created,
  'آخر تحديث ناجح للبيانات: '+snapshot.updated,
  ...(snapshot.kind==='fuel'?['تاريخ أسعار المحروقات المنشورة: '+snapshot.sourceUpdated]:[]),
  snapshot.stale?'تنبيه: بيانات محفوظة أو غير حديثة، وليست سعرًا لحظيًا.':'الأسعار المتاحة وقت إنشاء الصورة'];
 lines.forEach((line,i)=>text(ctx,line,947,base+33+i*34,i===0?21:19,
   i===0?'#fff5d7':'#d6ead8',750,'right',820));
 const noteY=base+192;
 text(ctx,snapshot.footnote,943,noteY,17,'#dfebd9',650,'right',817);
 const output=canvas.toBuffer('image/png');
 if(output.length<30000||output.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')
  throw Error('Failed to render original Hasibat price PNG');
 if(output.readUInt32BE(16)!==1080||output.readUInt32BE(20)!==H)throw Error('Unexpected PNG dimensions');
 return {buffer:output,width:1080,height:H};
}
return {render,snapshotGold,snapshotFuel,wrap};

})();
const owner='https://hasibat-web-pilot.hasibat-al-lira-services.workers.dev';
const allowed={fx:'currency',gold:'gold',fuel:'fuel'};
const src={currency:'https://sp-today.com/currencies',gold:'https://sp-today.com/gold',fuel:'https://sp-today.com/energy'};
const ages={currency:15*60000,gold:90*60000,fuel:7*86400000};
const maxBytes=48000;
const time=new Intl.DateTimeFormat('en',{timeZone:'Asia/Damascus',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=new Intl.DateTimeFormat('ar-SY',{timeZone:'Asia/Damascus',dateStyle:'short',timeStyle:'medium'});
const codes=['USD','EUR','TRY'],karats=['24K','22K','21K','18K','14K'],products=['gasoline95','gasoline90','diesel','lpg10kg'];
const n=(b,s,min,max)=>Number.isFinite(b)&&Number.isFinite(s)&&b>=min&&s>=b&&s<=max;
const timestamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const check=(ok,label)=>{if(!ok)throw Error(label);};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function slotKinds(t,now){
 if(!Number.isFinite(t)||now<t||now-t>90_000)return [];
 const [h,m]=time.format(t).split(':').map(Number);
 if(![0,5,10,15,20,30,40,50,55].includes(m))return [];
 return [7,11,15,19].includes(h)?['fx']:h===9?['gold','fuel']:[];
}
export function validate(d,k,now){
 const rows=d?.rows,t=timestamp(d?.sourceUpdatedAt);
 check(d?.kind===k&&d.provider==='SP Today'&&d.source===src[k]&&d.publishable===true&&d.sourceUnit==='SYP_NEW'&&d.oldPerNew===100,'canonical-contract');
 check(Number.isFinite(t)&&t<=now&&now-t<ages[k],'stale-or-future');
 const select=(keys,key,valid)=>{
  check(rows.length===keys.length,'wrong-row-count');
  return keys.map(id=>{const filtered=rows.filter(r=>r?.[key]===id);check(filtered.length===1&&valid(filtered[0]),'invalid-row');return filtered[0];});
 };
 check(Array.isArray(rows),'missing-rows');
 let sorted;
 const exactOldest=values=>{const times=values.map(timestamp);check(times.every(x=>Number.isFinite(x)&&x<=now)&&Math.min(...times)===t,'timestamp-mismatch');};
 if(k==='currency'){
  check(d.market==='damascus','wrong-market');
  sorted=select(codes,'code',q=>n(q.buyNew,q.sellNew,q.code==='TRY'?.1:10,200000));
  exactOldest(sorted.map(q=>q.sourceUpdatedAt));
 }else if(k==='gold'){
  check(Math.floor((now+10800000)/86400000)===Math.floor((t+10800000)/86400000),'stale-or-future');
  check(d.market==='damascus','wrong-market');
  sorted=select(karats,'karat',q=>n(q.sypBuy,q.sypSell,500,2e6)&&n(q.usdBuy,q.usdSell,1,20000)&&q.sourceTimes?.length===2);
  exactOldest(sorted.flatMap(q=>q.sourceTimes));
 }else{
  check(/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(d.sourceDate),'fuel-date');
  const local=new Date(t+10800000);const [d1,m,y]=d.sourceDate.split('/').map(Number);
  check(local.getUTCDate()===d1&&local.getUTCMonth()+1===m&&local.getUTCFullYear()===y,'fuel-date');
  sorted=select(products,'id',q=>n(q.newSyp,q.newSyp,10,20000));
  check(sorted[0].newSyp>=sorted[1].newSyp&&sorted[3].newSyp>sorted[2].newSyp,'fuel-value-order');
 }
 return {...d,rows:sorted,asOf:t,validUntil:t+ages[k]};
}
async function readBoundedJson(response){
 const reader=response.body.getReader(), chunks=[];
 let length=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   length+=value.byteLength;
   if(length>maxBytes){await reader.cancel();throw Error('payload-bound');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function readFeed(k,{fetcher=fetch,clock=Date.now,observe=()=>{}}={}){
 let response;
 try{
  response=await fetcher(owner+'/api/original-prices/'+k,{redirect:'error',headers:{accept:'application/json','cache-control':'no-cache'},cache:'no-store',signal:AbortSignal.timeout(9000)});
 }catch(e){observe(k,'source_fetch_failed',null);throw e;}
 if(!response.body||!response.headers.get('content-type')?.includes('application/json')){
  await response.body?.cancel();observe(k,'source_response_invalid',null);
  if(response.status===503)return null;
  throw Error('source-response');
 }
 let data;
 try{data=await readBoundedJson(response);}catch(e){observe(k,'source_response_invalid',null);throw e;}
 const at=timestamp(data?.sourceUpdatedAt);
 const sourceTime=Number.isFinite(at)?new Date(at).toISOString():null;
 if(!response.ok){
  const stale=[data?.reason,data?.error,data?.code].includes('canonical_source_stale');
  observe(k,stale?'source_stale':'source_unavailable',sourceTime);
  if(response.status===503)return null;
  throw Error('source-response');
 }
 let validated;
 try{validated=validate(data,k,clock());}
 catch(e){observe(k,e.message==='stale-or-future'?'source_time_rejected':'source_data_rejected',sourceTime);throw e;}
 observe(k,'source_verified',sourceTime);
 return validated;
}
const contentLabel={fx:'💱 أسعار الصرف',gold:'🪙 أسعار الذهب',fuel:'⛽ أسعار المحروقات'};
const labels={gasoline95:['بنزين 95','لتر'],gasoline90:['بنزين 90','لتر'],diesel:['مازوت','لتر'],lpg10kg:['غاز منزلي','أسطوانة (10 كغ)']};
const labelTag={fx:'أسعار_العملات',gold:'أسعار_الذهب',fuel:'أسعار_المحروقات'};
const midpoint=q=>(q.buyNew+q.sellNew)/2;
export function verifyPng(bytes){
 return Buffer.isBuffer(bytes)&&bytes.length>=40000&&bytes.length<=1500000&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.subarray(12,16).toString('ascii')==='IHDR'&&bytes.readUInt32BE(16)===1080&&bytes.readUInt32BE(20)>=1400&&bytes.readUInt32BE(20)<=2600&&bytes.subarray(-12).toString('hex')==='0000000049454e44ae426082';
}
export async function makeAsset({kind,data,currency,now=Date.now()}){
 const d=validate(data,allowed[kind],now);
 const when=new Date(now);let result, expires=d.validUntil;
 if(kind==='fx'){
  const [u,e,t]=d.rows;runnable(d);
  result={buffer:await renderOriginalFx({rates:{usdBuy:u.buyNew,usdSell:u.sellNew,eurBuy:e.buyNew,eurSell:e.sellNew,tryBuy:t.buyNew,trySell:t.sellNew,checkedAt:d.asOf}})};
 }else if(kind==='gold'){
  result=await price.render(price.snapshotGold({checkedAt:d.asOf,...Object.fromEntries(d.rows.map(q=>['g'+q.karat.slice(0,-1),q]))},when));
 }else{
  const fx=validate(currency,'currency',now);
  expires=Math.min(expires,fx.validUntil);
  const rows=d.rows.map(r=>({id:r.id,label:labels[r.id][0],unit:labels[r.id][1],newSyp:r.newSyp}));
  result=await price.render(price.snapshotFuel({checkedAt:d.asOf,source:d.source,sourceUpdatedAt:d.sourceDate,stale:false,rows},fx.rows[0].sellNew,when));
 }
 check(verifyPng(result.buffer),'invalid-original-card');
 const caption=[contentLabel[kind]+' — حاسبة الليرة السورية',kind==='fuel'?'تاريخ نشرة المصدر: '+d.sourceDate:'آخر تحديث للمصدر: '+stamp.format(d.asOf)+' (توقيت دمشق)',' #'+labelTag[kind]+' #حاسبة_الليرة'].join('\n').trim();
 return {verified:true,...(kind==='fx'?{engine:'hasibat-apk-share-results'}:{}),bytes:result.buffer,sha256:digest(result.buffer),asOf:new Date(d.asOf).toISOString(),validUntil:new Date(expires).toISOString(),caption};
}
function runnable(d){check(d.rows.length===3,'missing-conversion-row');}
// Feed I/O must not lock the news renderer. Only the image step needs exclusive access.
export function createPriceRunner({tryEnter,leave,render=renderApprovedPrice,wait=ms=>new Promise(r=>setTimeout(r,ms))}){
 const pending=new Set();
 return async function run(kind,{clock=Date.now,observe=()=>{},cancelled=()=>false,...rest}={}){
  if(!Object.hasOwn(allowed,kind))throw Error('invalid_kind');
  if(pending.has(kind)){observe(kind,'duplicate_request',null);return null;}
  pending.add(kind);
  const started=clock();
  let held=false;
  try{
   const enter=async (expires,asOf)=>{
    const deadline=Math.min(started+15500,clock()+3500);
    for(;;){
     const now=clock();
     if(cancelled()){observe(kind,'client_disconnected',asOf);return false;}
     if(expires-now<=20000){observe(kind,'expired_before_render',asOf);return false;}
     if(now>deadline){observe(kind,'renderer_busy',asOf);return false;}
     if(tryEnter()){held=true;return true;}
     if(now===deadline){observe(kind,'renderer_busy',asOf);return false;}
     await wait(Math.min(75,deadline-now));
    }
   };
   return await render(kind,{...rest,clock,observe,enter});
  }finally{
   pending.delete(kind);
   if(held)leave();
  }
 };
}
export async function renderApprovedPrice(kind,{fetcher=fetch,clock=Date.now,observe=()=>{},enter}={}){
 if(!Object.hasOwn(allowed,kind))throw Error('invalid_kind');
 const data=await readFeed(allowed[kind],{fetcher,clock,observe});
 if(!data)return null;
 let currency;
 if(kind==='fuel'){currency=await readFeed('currency',{fetcher,clock,observe});if(!currency)return null;}
 if(enter&&!await enter(Math.min(data.validUntil,currency?.validUntil??Infinity),new Date(data.asOf).toISOString()))return null;
 observe(kind,'render_started',new Date(data.asOf).toISOString());
 let a;
 try{
  if(kind!=='fx')await acquireAssets(fetcher);
  a=await makeAsset({kind,data,currency,now:clock()});
 }catch(e){observe(kind,e.message==='invalid-original-card'?'image_verification_failed':'render_failed',new Date(data.asOf).toISOString());if(kind==='fx'){const m=String(e?.message||'');const type=/target.*closed|browser.*closed/i.test(m)?'browser_closed':/Timeout|timed out/i.test(m)?'browser_timeout':/cannot launch|failed to launch|shared libraries/i.test(m)?'browser_launch':/^(hasibat_[a-z_]+|invalid-original-card)$/.test(m)?m:'other';console.info(JSON.stringify({job:'hasibat-card',kind:'fx',stage:'failure_detail',type}));}throw e;}
 if(Date.parse(a.validUntil)<=clock()){observe(kind,'expired_before_return',a.asOf);return null;}
 return a;
}
