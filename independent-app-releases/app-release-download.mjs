import {postgres} from './pg.mjs';
const LIMIT=20971520;
const noStore={'cache-control':'no-store','x-content-type-options':'nosniff'};
const denied=(status=404)=>new Response(null,{status,headers:noStore});
export function validReleaseRef(r){
 return r?.scope==='publisher'&&Number.isSafeInteger(r.file_size)&&r.file_size>=1024&&r.file_size<=LIMIT&&/^[A-Za-z0-9_-]{20,512}$/.test(r.file_id||'')&&/^[A-Za-z0-9_-]{1,120}$/.test(r.file_unique_id||'');
}
export async function fetchCandidateBytes(ref,token,fetcher=fetch){
 if(!validReleaseRef(ref)||typeof token!=='string'||!/^\d{6,20}:[A-Za-z0-9_-]{20,100}$/.test(token))return null;
 const r=await fetcher('https://api.telegram.org/bot'+token+'/getFile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({file_id:ref.file_id}),redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(r.status!==200)return null;
 const j=await r.json(),f=j?.result;
 if(j?.ok!==true||f?.file_unique_id!==ref.file_unique_id||f.file_size!==ref.file_size||typeof f.file_path!=='string'||f.file_path.length>512||!f.file_path.split('/').every(x=>/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/.test(x)))return null;
 const file=await fetcher('https://api.telegram.org/file/bot'+token+'/'+f.file_path,{headers:{accept:'application/octet-stream,application/vnd.android.package-archive'},redirect:'manual',signal:AbortSignal.timeout(25000)});
 const len=file.headers.get('content-length');
 if(file.status!==200||!file.body||(len!==null&&Number(len)!==ref.file_size)){await file.body?.cancel();return null}
 const rd=file.body.getReader(),out=new Uint8Array(ref.file_size);let n=0;
 try{for(;;){const x=await rd.read();if(x.done)break;if(n+x.value.length>out.length){await rd.cancel();return null}out.set(x.value,n);n+=x.value.length}}finally{rd.releaseLock()}
 if(n!==out.length||out[0]!==80||out[1]!==75||out[2]!==3||out[3]!==4)return null;
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',out)),x=>x.toString(16).padStart(2,'0')).join('');
 return {bytes:out,sha256};
}
export async function readPendingRelease(request,env,mid){
 const u=new URL(request.url);
 if(u.hostname!=='publisher.internal'||request.method!=='GET'||u.search||!Number.isSafeInteger(mid)||mid<1||mid>99999999||!env.SENDER_DB)return denied();
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 try{
  const [r]=await sql`select midan_dispatch.read_app_release_candidate_v1(${mid}::bigint) as ref`;
  if(!validReleaseRef(r?.ref))return denied();
  const file=await fetchCandidateBytes(r.ref,env.TELEGRAM_BOT_TOKEN);
  if(!file)return denied(503);
  // Recheck identity after downloading; no public delivery or publication is authorized here.
  const [fresh]=await sql`select midan_dispatch.read_app_release_candidate_v1(${mid}::bigint) as ref`;
  if(!fresh?.ref||fresh.ref.file_unique_id!==r.ref.file_unique_id||fresh.ref.file_id!==r.ref.file_id||fresh.ref.file_size!==r.ref.file_size)return denied(409);
  return new Response(file.bytes,{headers:{...noStore,'content-type':'application/octet-stream','content-length':String(file.bytes.byteLength),'x-release-sha256':file.sha256,'x-release-verification':'bytes-only'}});
 }catch{return denied(503)}finally{await sql.end({timeout:1}).catch(()=>{})}
}


export async function listPendingReleases(request,env){
 const u=new URL(request.url);
 if(u.hostname!=='publisher.internal'||request.method!=='GET'||u.search||!env.SENDER_DB)return denied();
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 try{
  const [r]=await sql`select midan_dispatch.list_ci_pending_releases_v1() as rows`;
  if(!Array.isArray(r?.rows)||r.rows.length>10||r.rows.some(x=>!Number.isSafeInteger(x?.mid)||x.mid<1||x.mid>99999999||!Number.isSafeInteger(x?.bytes)||x.bytes<1024||x.bytes>LIMIT))return denied(503);
  return Response.json({candidates:r.rows.map(x=>({mid:x.mid,bytes:x.bytes}))},{headers:noStore});
 }catch{return denied(503)}finally{await sql.end({timeout:1}).catch(()=>{})}
}
