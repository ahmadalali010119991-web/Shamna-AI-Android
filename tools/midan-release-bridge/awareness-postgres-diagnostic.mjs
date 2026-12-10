import {postgres} from './pg.mjs';
import {checkOriginalAsset,damascusSlot} from './awareness.mjs';
import {dispatchSlot} from './awareness-dispatch.mjs';
const dest='-1004321446340';
const db=env=>postgres(env.SENDER_DB.connectionString,{max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5});
const hex=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
export async function runPgAwareness(env,manifest,tick,transport=fetch){
 const slot=damascusSlot(tick);
 if(!slot||damascusSlot(Date.now())!==slot)return {status:'outside-window'};
 if(env.AWARENESS_ENABLED!=='1'||env.AWARENESS_PG_ENABLED!=='1'||env.TELEGRAM_CHAT_ID!=='@maydan_alkhabar'||!env.TELEGRAM_BOT_TOKEN)return {status:'unconfigured'};
 const sql=db(env);
 let attempt=null,failure=null,http=null;
 try{
  const result=await dispatchSlot('awareness',{
   digest:hex,
   getVerifiedAsset:async()=>{
    const [{item}={}]=await sql`select midan_schedule.next_awareness_v1() as item`;
    if(!item)return null;
    const m=manifest[item.image-1];
    if(m?.id!==item.image||m.sha256!==item.digest||m.type!=='image/png'||typeof m.caption!=='string'||m.caption.length>1024)return null;
    const a=await checkOriginalAsset(env.ASSETS,m);
    if(a.status!=='ok')return null;
    return {verified:true,sha256:m.sha256,bytes:new Uint8Array(a.bytes),validUntil:item.closeAt,cycle:item.cycle,image:item.image,caption:m.caption};
   },
   ledger:{
    async claim(o){const [r]=await sql`select midan_schedule.claim_awareness_v1(${o.sha256},${o.validUntil}::timestamptz,${o.cycle}::integer,${o.image}::smallint) token`;attempt=r?.token??null;return r?.token;},
    async beginSend(token,sha){const [r]=await sql`select midan_schedule.begin_awareness_v1(${token}::uuid,${sha}) ok`;return r?.ok===true;},
    async confirm(token,receipt){try{const [r]=await sql`select midan_schedule.confirm_awareness_v1(${token}::uuid,${sql.json(receipt)}::jsonb) ok`;failure=r?.ok===true?'receipt_confirmed':'receipt_rejected';return r?.ok===true;}catch(e){failure='receipt_database_error';throw e;}},
    async finishWithoutReceipt(token,rejected){await sql`select midan_schedule.stop_awareness_v1(${token}::uuid,${rejected}::boolean)`;}
   },
   sendPhoto:async ({bytes,caption})=>{
    const form=new FormData();
    form.append('chat_id',dest);form.append('photo',new Blob([bytes],{type:'image/png'}),'midan-awareness.png');form.append('caption',caption);form.append('allow_paid_broadcast','false');
    let r,j;
    try{r=await transport('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendPhoto',{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(20000)});}
    catch(e){failure=e?.name==='TimeoutError'||e?.name==='AbortError'?'transport_timeout':'transport_error';throw e;}
    http=Number.isInteger(r.status)&&r.status>=100&&r.status<=599?r.status:null;
    try{j=await r.json();}catch(e){failure='invalid_response_json';throw e;}
    if(r.ok&&j?.ok===true){
     if(j.result?.caption!==caption){failure='caption_mismatch';return {definitivelyNotSent:false};}
     failure='receipt_received';return {receipt:j.result};
    }
    const definitive=!r.ok&&j?.ok===false&&r.status===j.error_code&&[400,401,403,429].includes(j.error_code);
    failure=definitive?'telegram_rejected':'telegram_response_unverified';
    return {definitivelyNotSent:definitive};
   }
  });
  return {status:result.state,slot,...(result.messageId?{messageId:result.messageId}:{})};
 }finally{
  if(attempt&&failure){try{await sql`select midan_schedule.record_awareness_diagnostic_v1(${attempt}::uuid,${failure},${http}::smallint)`;}catch{console.log(JSON.stringify({job:'midan-awareness-diagnostic',state:failure,httpStatus:http}));}}
  await sql.end({timeout:1}).catch(()=>{});
 }
}
export async function pgAwarenessPublications(env){
 const sql=db(env);
 try{return (await sql`select image_id,telegram_mid::integer as message_id,published_at as completed_at from midan_schedule.published_awareness_v1()`).map(r=>({...r,completed_at:new Date(r.completed_at).toISOString()}));}
 finally{await sql.end({timeout:1}).catch(()=>{});}
}

