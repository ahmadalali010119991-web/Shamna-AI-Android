import {wakeFacebook} from './instant-wake-sender.mjs';
import {postgres} from './pg.mjs';
import {dispatchSlot} from './awareness-dispatch.mjs';
const labels={fx:'أسعار الصرف',gold:'أسعار الذهب',fuel:'أسعار المحروقات'};
const calc='https://hasibat-web-pilot.hasibat-al-lira-services.workers.dev/';
const max=1500000;
const dt=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Damascus',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function rateKinds(t,now){
 if(!Number.isFinite(t)||now<t||now-t>90000)return [];
 const [h,m]=dt.format(t).split(':').map(Number);
 return [0,5,10,15,20,30,40,50,55].includes(m)?h===9?['gold','fuel']:[7,11,15,19].includes(h)?['fx']:[]:[];
}
const iso=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)?Date.parse(x):NaN;
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',x)),b=>b.toString(16).padStart(2,'0')).join('');
export async function acceptPriceCard(kind,r,clock=Date.now){
 if(!Object.hasOwn(labels,kind)||r.status!==200||r.headers.get('content-type')!=='image/png'||!r.body){await r.body?.cancel();return null;}
 const h=r.headers,a=h.get('x-source-as-of'),v=h.get('x-valid-until'),wanted=h.get('x-card-sha256'),cn=h.get('x-card-caption-b64')||'',n=Number(h.get('content-length')), now=clock();
 const sourceAt=iso(a),until=iso(v),age={fx:900000,gold:5400000,fuel:604800000}[kind];
 if(!Number.isSafeInteger(n)||n<40000||n>max||!/^[a-f0-9]{64}$/.test(wanted||'')||until<=now||sourceAt>now||now-sourceAt>=age||!Number.isFinite(until)||!Number.isFinite(sourceAt)||until>sourceAt+age||cn.length>2500||!/^[+/A-Za-z0-9]+={0,2}$/.test(cn)){await r.body.cancel();return null;}
 const caption=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(cn),x=>x.charCodeAt(0)));
 if(caption.length>1024||!caption.includes(labels[kind]+' — حاسبة الليرة السورية')){await r.body.cancel();return null;}
 const rd=r.body.getReader(),bytes=new Uint8Array(n);let off=0;
 try{for(;;){const x=await rd.read();if(x.done)break;if(off+x.value.length>n){await rd.cancel();return null;}bytes.set(x.value,off);off+=x.value.length;}}finally{rd.releaseLock();}
 const d=new DataView(bytes.buffer), pg=[137,80,78,71,13,10,26,10];
 if(off!==n||!pg.every((x,i)=>x===bytes[i])||d.getUint32(16)!==1080||d.getUint32(20)<1400||d.getUint32(20)>2600||await sha(bytes)!==wanted||until<=clock())return null;
 return {verified:true,bytes,caption,sha256:wanted,asOf:a,validUntil:v};
}
async function channel(env,{kind,bytes,caption},transport){
 const f=new FormData();f.append('chat_id','-1004321446340');f.append('photo',new Blob([bytes],{type:'image/png'}),'hasibat-'+kind+'.png');f.append('caption',caption);f.append('allow_paid_broadcast','false');
 f.append('reply_markup',JSON.stringify({inline_keyboard:[[{text:'فتح الحاسبة',url:calc}]]}));
 const r=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendPhoto',{method:'POST',body:f,redirect:'manual',signal:AbortSignal.timeout(18000)});
 const j=await r.json();
 if(r.ok&&j.ok===true&&j.result?.caption===caption)return {receipt:j.result};
 return {definitivelyNotSent:!r.ok&&j.ok===false&&r.status===j.error_code&&[400,401,403,429].includes(j.error_code)};
}
export async function runPgPrices(env,tick,transport=fetch){
 const kinds=rateKinds(tick,Date.now()),out={};
 if(!kinds.length)return out;
 const permitted=env.LIVE_SEND==='1'&&env.LEGACY_NEWS_DISABLED==='1'&&env.TELEGRAM_CHAT_ID==='@maydan_alkhabar'&&Boolean(env.TELEGRAM_BOT_TOKEN)&&Boolean(env.REGIONAL_CARD_RENDERER);
 if(!env.SENDER_DB){console.log(JSON.stringify({job:'midan-rates-native',stage:'database_binding_missing',tick}));return out;}
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5});
 try{
  for(const kind of kinds){
   let stage='publisher_guard',sourceAt=null;
   try{
    if(!permitted)continue;
    stage='slot_query';
    const [gate]=await sql`select midan_schedule.assets_slot_open_v1(${kind}) ok`;
    if(gate?.ok!==true){stage='slot_closed';continue;}
    const getVerifiedAsset=async()=>{
     stage='preparation_request';
     const response=await env.REGIONAL_CARD_RENDERER.fetch(new Request('https://midan-card-preparation.internal/prepare-original-rate/'+kind,{signal:AbortSignal.timeout(26000)}));
     stage=response.ok?'image_verification':'preparation_http_'+response.status;
     const stamp=response.headers.get('x-source-as-of');
     if(Number.isFinite(iso(stamp)))sourceAt=stamp;
     const asset=await acceptPriceCard(kind,response);
     if(asset)stage='claim';
     return asset;
    };
    out[kind]=await dispatchSlot(kind,{
     digest:sha,getVerifiedAsset, sendPhoto:a=>channel(env,{kind,...a},transport),
     ledger:{
      async claim(a){return (await sql`select midan_schedule.assets_claim_v1(${kind},${a.sha256},${a.asOf}::timestamptz,${a.validUntil}::timestamptz) token`)[0]?.token;},
      async beginSend(t,s){stage='begin_send';return (await sql`select midan_schedule.assets_begin_v1(${t}::uuid,${s}) ok`)[0]?.ok===true;},
      async confirm(t,r){stage='receipt';return (await sql`select midan_schedule.assets_confirm_v1(${t}::uuid,${sql.json(r)}::jsonb) ok`)[0]?.ok===true;},
      async finishWithoutReceipt(t,r){stage='send_outcome';await sql`select midan_schedule.assets_stop_v1(${t}::uuid,${r}::boolean)`;}
     }
    });
    if(out[kind]?.state==='sent')await wakeFacebook(env,out[kind].messageId);
   }catch{out[kind]={state:'unavailable'};}
   finally{
    const outcome=out[kind]?.state||'skipped';
    try{await sql`select midan_schedule.record_card_tick_v1(${kind},${new Date(tick).toISOString()}::timestamptz,${stage},${outcome},${sourceAt}::timestamptz)`;}
    catch{console.log(JSON.stringify({job:'midan-rates-trace',kind,tick,stage,outcome,sourceAt}));}
   }
  }
  return out;
 }finally{await sql.end({timeout:1}).catch(()=>{});}
}
