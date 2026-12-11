// Private retrieval of the exact photograph accepted by Telegram. Read-only, no publication.
import {postgres} from './pg.mjs';
const fail=(status=503)=>new Response(null,{status,headers:{'cache-control':'no-store'}});
export async function scheduledFacebookPhoto(req,env,fetcher=fetch){
 const u=new URL(req.url),m=u.pathname.match(/^\/internal\/facebook-scheduled-photo\/([1-9]\d{0,14})$/);
 if(req.method!=='GET'||u.hostname!=='publisher.internal'||!m||u.search||!env.TELEGRAM_BOT_TOKEN||!env.SENDER_DB)return fail(404);
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,prepare:false,fetch_types:false,connect_timeout:5,idle_timeout:5});
 let row;
 try{
  [row]=await sql.unsafe("select s.photo_file_id,s.photo_unique_id,s.photo_bytes from midan_facebook.scheduled_receipts s join midan_facebook.confirmed_items c using(message_id) where s.message_id=$1 and c.job->>'kind' in ('rates','awareness')",[m[1]]);
 }catch{return fail()}finally{await sql.end({timeout:1}).catch(()=>{})}
 if(!row||!/^[A-Za-z0-9_-]{20,300}$/.test(row.photo_file_id)||!/^[A-Za-z0-9_-]{1,120}$/.test(row.photo_unique_id)||!Number.isInteger(row.photo_bytes)||row.photo_bytes<1||row.photo_bytes>8388608)return fail(404);
 try{
  const base='https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN;
  const meta=await fetcher(base+'/getFile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({file_id:row.photo_file_id}),redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(!meta.ok){await meta.body?.cancel();return fail()}
  const data=await meta.json(),f=data.result;
  if(data.ok!==true||f?.file_unique_id!==row.photo_unique_id||f.file_size!==row.photo_bytes||typeof f.file_path!=='string'||f.file_path.length>512||!f.file_path.split('/').every(x=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/.test(x)))return fail();
  const r=await fetcher('https://api.telegram.org/file/bot'+env.TELEGRAM_BOT_TOKEN+'/'+f.file_path,{redirect:'manual',signal:AbortSignal.timeout(15000)});
  if(!r.ok||!r.body){await r.body?.cancel();return fail()}
  const out=new Uint8Array(row.photo_bytes),rd=r.body.getReader();let n=0;
  try{for(;;){const x=await rd.read();if(x.done)break;if(n+x.value.length>out.length){await rd.cancel();return fail()}out.set(x.value,n);n+=x.value.length}}finally{rd.releaseLock()}
  const jpeg=n>4&&out[0]===255&&out[1]===216&&out[2]===255&&out[n-2]===255&&out[n-1]===217;
  const png=n>24&&[137,80,78,71,13,10,26,10].every((v,i)=>out[i]===v);
  if(n!==out.length||(!jpeg&&!png))return fail();
  return new Response(out,{headers:{'content-type':jpeg?'image/jpeg':'image/png','content-length':String(n),'cache-control':'no-store','x-content-type-options':'nosniff'}});
 }catch{return fail()}
}
