import {postgres} from './pg.mjs';
export function releaseCandidate(update,scope,now=Date.now()){
 const m=update?.channel_post,d=m?.document;
 if(String(m?.chat?.id??'')!=='-1004321446340'||!d||!['publisher','listener'].includes(scope))return null;
 const n=d.file_name;
 if(typeof n!=='string'||n.length<5||n.length>180||!/[.]apk$/i.test(n)||/[\u0000-\u001f\u007f/\\]/.test(n))return null;
 if(!Number.isSafeInteger(m.message_id)||m.message_id<1||m.message_id>99999999||!Number.isSafeInteger(m.date)||m.date*1000<now-86400000||m.date*1000>now+60000||!Number.isSafeInteger(update.update_id)||update.update_id<0||update.update_id>=1e12)return null;
 if(!Number.isSafeInteger(d.file_size)||d.file_size<1024||d.file_size>209715200||!/^[A-Za-z0-9_-]{20,512}$/.test(d.file_id||'')||!/^[A-Za-z0-9_-]{1,120}$/.test(d.file_unique_id||''))return null;
 return {mid:m.message_id,scope,update:update.update_id,at:new Date(m.date*1000).toISOString(),file:d.file_id,unique:d.file_unique_id,name:n,size:d.file_size};
}
export async function captureReleaseCandidate(env,c){
 if(!env.SENDER_DB)throw Error('release_inbox_unavailable');
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 try{const [r]=await sql`select midan_dispatch.capture_app_release_candidate_v1('-1004321446340',${c.mid}::bigint,${c.scope},${c.update}::bigint,${c.at}::timestamptz,${c.file},${c.unique},${c.name},${c.size}::bigint) as state`;
 if(!['captured','duplicate','identity_conflict','invalid'].includes(r?.state))throw Error('release_inbox_unconfirmed');
 return r.state;
 }finally{await sql.end({timeout:1}).catch(()=>{})}
}