import {postgres} from './pg.mjs';
import {verifiedCompleteMp4} from './complete-mp4-v4.mjs';
const base='https://midan-native-media-reader.onrender.com';
const hex=/^[a-f0-9]{64}$/,jobPattern=/^[a-f0-9]{32}$/;
const enc=new TextEncoder();
const toHex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
export async function signedReaderRequest(env,method,path,body=''){
 if(!hex.test(env.MIDAN_NATIVE_READER_HMAC||'')||!['GET','POST'].includes(method)||!(path==='/v1/prepare'||/^\/v1\/jobs\/[a-f0-9]{32}(?:\/(?:video|ack))?$/.test(path)))throw Error('reader_request_invalid');
 const ts=String(Math.floor(Date.now()/1000)),nonce=toHex(crypto.getRandomValues(new Uint8Array(16))),digest=toHex(await crypto.subtle.digest('SHA-256',enc.encode(body)));
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(env.MIDAN_NATIVE_READER_HMAC.match(/../g),v=>parseInt(v,16)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=toHex(await crypto.subtle.sign('HMAC',key,enc.encode([method,path,ts,nonce,digest].join('\n'))));
 return fetch(base+path,{method,headers:{'x-midan-timestamp':ts,'x-midan-nonce':nonce,'x-midan-signature':signature,...(method==='POST'?{'content-type':'application/json'}:{})},...(method==='POST'?{body}:{}),redirect:'manual',signal:AbortSignal.timeout(24000)});
}
async function smallJson(r){const t=await r.text();if(t.length>8000)throw Error('response_limit');return JSON.parse(t);}
export async function runNativeReaderProbe(env){
 if(!env.SENDER_DB||!hex.test(env.MIDAN_NATIVE_READER_HMAC||''))return;
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 const lease=crypto.randomUUID();let row;
 try{
 [row]=await sql`select * from midan_dispatch.claim_native_reader_probe_v1(${lease}::uuid)`;
 if(!row)return;
 const mid=Number(row.mid),size=Number(row.expected_bytes),editedAt=Number(row.edit_epoch);
 let state=row.job_id?'polling':'pending',job=row.job_id??null,diag='deferred',result=null;
 try{
 const ref={channel:'maydan_alkhabar',peerId:'4321446340',messageId:mid,expectedBytes:size,expectedEditedAt:editedAt};
 const path=job?'/v1/jobs/'+job:'/v1/prepare';
 const r=await signedReaderRequest(env,job?'GET':'POST',path,job?'':JSON.stringify(ref));
 if(!r.ok){diag='reader_http_'+r.status;await r.body?.cancel();if([400,401,403,404,415].includes(r.status))state='failed';}
 else{
 const j=await smallJson(r);
 if(!jobPattern.test(j.jobId||'')||(job&&j.jobId!==job))throw Error('reader_job_identity');
 job=j.jobId;
 if(j.state==='failed'){state='failed';diag=/^[A-Z_]{1,80}$/.test(j.error||'')?j.error:'reader_job_failed';}
 else if(j.state==='running'){state='polling';diag='processing';}
 else if(j.state==='ready'){
 const p=j.result;
 if(!p||p.peerId!==ref.peerId||p.messageId!==mid||p.originalBytes!==size||p.editedAt!==editedAt||!hex.test(p.originalSha256||'')||!hex.test(p.sha256||'')||!Number.isSafeInteger(p.bytes)||p.bytes<64)throw Error('reader_result_mismatch');
 if(p.bytes>20*1024*1024){state='failed';diag='verified_reader_output_above_transport_limit';}
 else{
 const v=await signedReaderRequest(env,'GET','/v1/jobs/'+job+'/video');
 const file=await verifiedCompleteMp4(v);
 if(file.size!==p.bytes||file.sha256!==p.sha256)throw Error('reader_output_integrity');
 state='verified';diag='live_telegram_read_and_full_mp4_verified';
 result={...p,verifiedBytes:file.size,verifiedSha256:file.sha256,realTelegram:true};
 const ack=await signedReaderRequest(env,'POST','/v1/jobs/'+job+'/ack','{}');await ack.body?.cancel();result.cleanupAcknowledged=ack.ok;
 }
 }else throw Error('reader_state_invalid');
 }
 }catch(e){diag=/^[a-z_]{1,80}$/.test(e?.message||'')?e.message:'reader_network_or_timeout';if(['reader_job_identity','reader_result_mismatch','reader_output_integrity','reader_state_invalid'].includes(diag))state='failed';if(state==='verified')diag='live_telegram_read_and_full_mp4_verified';}
 const [rec]=await sql`select midan_dispatch.finish_native_reader_probe_v1(${lease}::uuid,${state},${job}::text,${diag},${sql.json(result)}::jsonb) as ok`;
 console.log(JSON.stringify({job:'midan-native-reader-live-probe',mid,state,diag,saved:rec?.ok===true}));
 }finally{await sql.end({timeout:1}).catch(()=>{})}
}