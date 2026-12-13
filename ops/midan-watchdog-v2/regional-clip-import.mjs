import {stage} from './regional-parts.mjs';
import {recoverMissing} from './missing-video-recovery.mjs';
import {Buffer} from 'node:buffer';
import {postgres} from './pg.mjs';
import {verifiedCompleteMp4} from './complete-mp4-v4.mjs';
export async function importRegionalClip(env){
 if(!env.SENDER_DB||!env.STAGED_MEDIA)return;
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 try{
  const [claim]=await sql`select midan_dispatch.claim_regional_video_import_v1() as item`;
  if(!claim?.item)return await recoverMissing(sql);
  const {url,lease}=claim.item;
  let detail=null,status='unavailable',hash=null,bytes=null;
  try{
   const u=new URL(url);
   if(u.protocol!=='https:'||u.username||u.password||u.port||!/(^|\.)(telegram-cdn\.org|telesco\.pe|telegram\.org|cdn-telegram\.org)$/i.test(u.hostname))throw Error('invalid_file');
   const response=await fetch(u.href,{redirect:'manual',signal:AbortSignal.timeout(20000)});
   if(response.status!==200){
    status=[404,429].includes(response.status)?'http_'+response.status:'http_error';
    await response.body?.cancel();
   }else if(!Number(response.headers.get('content-length'))||Number(response.headers.get('content-length'))>20971520){
    const clip=await stage(response,env.STAGED_MEDIA);status='ready';hash=clip.sha256;bytes=clip.size;
   }else{
    const clip=await verifiedCompleteMp4(response);
    status='storage_error';
    try{
     await env.STAGED_MEDIA.put('regional-original-v1:'+clip.sha256,clip.bytes,{expirationTtl:21900});
    }catch{
     const [backup]=await sql.begin(async tx=>{
      await tx`create temporary table midan_import_parts_v1 (pos integer primary key, part bytea not null) on commit drop`;
      for(let pos=0;pos<clip.size;pos+=262144){
       const part=Buffer.from(clip.bytes.buffer,clip.bytes.byteOffset+pos,Math.min(262144,clip.size-pos)).toString('base64');
       await tx`insert into pg_temp.midan_import_parts_v1 values(${pos},decode(${part},'base64'))`;
      }
      return tx`select midan_dispatch.save_regional_video_reserve_v1(${lease}::uuid,${clip.sha256}::text,string_agg(part,''::bytea order by pos)) as saved from pg_temp.midan_import_parts_v1`;
     });
     if(backup?.saved)return {state:'ready',storage:'reserve'};
     throw Error('bounded_reserve_unavailable');
    }
    status='ready';hash=clip.sha256;bytes=clip.size;
   }
  }catch(e){detail=/^[A-Z0-9_]{3,48}$/i.test(e?.code||'')?e.code:(e?.message==='bounded_reserve_unavailable'?'reserve_declined':e?.name||'error');
   if(e?.message==='size_limit')status='over_limit';
   if(['invalid_file','invalid_mp4','incomplete_file','video_http'].includes(e?.message))status='invalid_file';
  }
  await sql`select midan_dispatch.finish_regional_video_import_v1(${lease}::uuid,${status}::text,${hash}::text,${bytes}::integer)`;
  return {state:status,detail};
 }finally{await sql.end({timeout:1})}
}