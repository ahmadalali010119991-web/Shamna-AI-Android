import {reader,CAP} from './regional-parts.mjs';
// Internal-only bridge. No Facebook submission or public media URL.
import {postgres} from './pg.mjs';
import {playOwnerVideo} from './owner-publish.mjs';
import {verifiedCompleteMp4} from './complete-mp4-v4.mjs';
const ROUTE='/v1/facebook-video/prepare';
const TARGET='https://midan-video-worker-preflight.onrender.com'+ROUTE;
const HEX=/^[0-9a-f]{64}$/;
const allowed=/^(?:private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$/;
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const te=new TextEncoder();
const json=(state,status=200)=>Response.json({state},{status,headers:{'cache-control':'no-store'}});
async function identity(env,mid){
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
 try{const [row]=await sql.unsafe('select midan_dispatch.facebook_delivery_video_source_v1($1::bigint) as item',[mid]);return row?.item||null;}
 finally{await sql.end({timeout:1}).catch(()=>{});}
}
function metadata(value){
 if(typeof value!=='string'||value.length>8192||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('invalid_metadata');
 const b64=value.replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64),c=>c.charCodeAt(0))));
}

async function regionalBytes(env,src){
 if(src.bytes>20971520)return reader(env.STAGED_MEDIA,src);
 let raw=null;
 try{raw=await env.STAGED_MEDIA.get('regional-original-v1:'+src.sha256,'arrayBuffer');}catch{}
 if(!raw){
  try{return await reader(env.STAGED_MEDIA,src)}catch{}
  const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:5,idle_timeout:5});
  try{
   const bytes=new Uint8Array(src.bytes);let n=0;
   for(let pos=0;pos<src.bytes;pos+=262144){
    const size=Math.min(262144,src.bytes-pos);
    const [r]=await sql.unsafe("select encode(midan_dispatch.read_regional_video_reserve_v1($1,$2::integer,$3::integer,$4::integer),'base64') as data",[src.sourceKey,src.position,pos,size]);
    if(typeof r?.data!=='string')throw Error('reserve_missing');
    const part=Uint8Array.from(atob(r.data.replace(/\s/g,'')),c=>c.charCodeAt(0));
    if(part.length!==size)throw Error('reserve_incomplete');bytes.set(part,pos);n+=part.length;
   }
   if(n!==src.bytes)throw Error('reserve_incomplete');raw=bytes.buffer;
  }finally{await sql.end({timeout:1}).catch(()=>{})}
 }
 if(raw.byteLength!==src.bytes||hex(await crypto.subtle.digest('SHA-256',raw))!==src.sha256)throw Error('regional_digest_mismatch');
 return verifiedCompleteMp4(new Response(raw,{headers:{'content-type':'video/mp4','content-length':String(raw.byteLength)}}));
}

async function regionalGroupBytes(env,src){
 if(!Array.isArray(src.clips)||src.clips.length<2||src.clips.length>30||!Number.isSafeInteger(src.bytes)||src.bytes>20971520)throw Error('group_manifest');
 const raw=new Uint8Array(src.bytes),dv=new DataView(raw.buffer);raw.set(te.encode('MDV1'));dv.setUint32(4,src.clips.length);let pos=8;
 for(let k=0;k<src.clips.length;k++){
  const c=src.clips[k];if(c.position!==k+1||!HEX.test(c.sha256)||!Number.isInteger(c.bytes)||c.bytes<64||pos+36+c.bytes>raw.length)throw Error('group_clip');
  const clip=await regionalBytes(env,{sourceKey:src.sourceKey,position:c.position,sha256:c.sha256,bytes:c.bytes});
  if(clip.size!==c.bytes||clip.sha256!==c.sha256)throw Error('group_clip_changed');
  dv.setUint32(pos,c.bytes);raw.set(Uint8Array.from(c.sha256.match(/../g),x=>parseInt(x,16)),pos+4);raw.set(new Uint8Array(clip.bytes),pos+36);pos+=36+c.bytes;
 }
 if(pos!==src.bytes)throw Error('group_size');
 return {size:pos,bytes:raw,sha256:hex(await crypto.subtle.digest('SHA-256',raw))};
}
export async function facebookVideoBridge(req,env,send=fetch){
 const u=new URL(req.url),m=u.pathname.match(/^\/internal\/facebook-video-prepare\/([1-9][0-9]{0,14})$/);
 if(u.hostname!=='publisher.internal'||req.method!=='POST'||!m||u.search||!env.SENDER_DB||typeof env.MIDAN_WORKER_KEY!=='string'||env.MIDAN_WORKER_KEY.length<32)return json('not_found',404);
 const mid=Number(m[1]);let phase='identity';
 try{
  const src=await identity(env,mid);const rawMode=typeof src?.originalCaption==="string";
  if(!src||src.messageId!==mid||!allowed.test(src.sourceKey||'')||!HEX.test(src.revision||'')||!Number.isInteger(src.bytes)||src.bytes<64||src.bytes>(src.regional===true&&!src.group?CAP:20971520))return json('source_not_ready',409);
  phase='processor_health';const health=await send('https://midan-video-worker-preflight.onrender.com/v1/facebook-video/health',{method:'GET',redirect:'manual',signal:AbortSignal.timeout(90000)});let ready=false;try{if(health.ok){const check=await health.json();ready=check?.state==='video_ready'}else await health.body?.cancel()}catch{}if(!ready)return json('processor_health_'+health.status,503);
  let original,response;
  if(src.regional===true&&!src.group&&HEX.test(src.sha256||'')&&health.headers.get('x-midan-lookup')==='1'){
   phase='lookup';
   const time=String(Date.now()),nonce=hex(crypto.getRandomValues(new Uint8Array(16)));
   const key=await crypto.subtle.importKey('raw',te.encode(env.MIDAN_WORKER_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
   const signature=hex(await crypto.subtle.sign('HMAC',key,te.encode(['POST',ROUTE,src.sourceKey,src.sha256,time,nonce,'0',...(rawMode?['original-v1']:[]),'lookup-v1'].join('\n'))));
   response=await send(TARGET,{method:'POST',redirect:'manual',headers:{'content-type':'video/mp4','x-source-key':src.sourceKey,'x-original-sha256':src.sha256,'x-request-time':time,'x-request-nonce':nonce,'x-request-signature':signature,'x-midan-async':'1','x-midan-lookup':'1',...(rawMode?{'x-midan-mode':'original-v1'}:{})},body:new Uint8Array(0),signal:AbortSignal.timeout(110000)});
   if(response.status===404){await response.body?.cancel();response=null}
   else original={sha256:src.sha256,size:src.bytes};
  }
  if(!response){
  phase='original';original=src.group===true?await regionalGroupBytes(env,src):src.regional===true?await regionalBytes(env,src):await verifiedCompleteMp4(await playOwnerVideo(new Request('https://publisher.internal/archive/private-video/'+mid),env,mid));
  if(original.size!==src.bytes)return json('source_changed',409);
  const current=await identity(env,mid);
  if(!current||current.originalCaption!==src.originalCaption||current.sourceKey!==src.sourceKey||current.bytes!==src.bytes||current.revision!==src.revision)return json('source_changed',409);
  const time=String(Date.now()),nonce=hex(crypto.getRandomValues(new Uint8Array(16)));
  const key=await crypto.subtle.importKey('raw',te.encode(env.MIDAN_WORKER_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=hex(await crypto.subtle.sign('HMAC',key,te.encode(['POST',ROUTE,src.sourceKey,original.sha256,time,nonce,String(original.size),...(rawMode?['original-v1']:[])].join('\n'))));
  phase='processor';response=await send(TARGET,{method:'POST',redirect:'manual',headers:{'content-type':src.group===true?'application/x-midan-video-group':'video/mp4','x-source-key':src.sourceKey,'x-original-sha256':original.sha256,'x-request-time':time,'x-request-nonce':nonce,'x-request-signature':signature,'x-midan-async':'1',...(rawMode?{'x-midan-mode':'original-v1'}:{})},body:original.stream?original.stream():original.bytes,signal:AbortSignal.timeout(285000)});
  }
  if(response.status===202){await response.body?.cancel();return json('processor_pending',202);}
  if(response.status!==200||!response.body||response.headers.get('content-type')!=='video/mp4'){await response.body?.cancel();return json('processor_http_'+response.status,503);}
  phase='metadata';const len=Number(response.headers.get('content-length')),raw=response.headers.get('x-midan-video-metadata'),meta=metadata(raw);
  if(!Number.isInteger(len)||len<64||len>48*1024*1024||meta.original?.sha256!==original.sha256||meta.branded?.originalSha256!==original.sha256||meta.branded?.sourceKey!==src.sourceKey||meta.branded?.bytes!==len||!HEX.test(meta.outputSha256||'')||(src.group===true&&(meta.branded?.groupClips!==src.clips.length||JSON.stringify(meta.original?.groupClips)!==JSON.stringify(src.clips.map(c=>c.sha256))))){await response.body.cancel();return json('invalid_processor_output',502);}
  const b=meta.branded,d=meta.original.durationMs/1000,isKh=src.sourceKey.startsWith('alkhabour:');
  const expected=!isKh||d<=5.5?0:d<15?d*.2:5.5;
  const slateOK=expected===0?b.endSlateSeconds===undefined:b.brandingVersion==='khabour-end-v1'&&Number.isFinite(b.endSlateSeconds)&&Math.abs(b.endSlateSeconds-expected)<.002;
  if(rawMode?(b.layoutVersion!=='original-v1'||meta.outputSha256!==original.sha256||len!==original.size):b.layoutVersion!=='midan-adaptive-v4'||!Number.isFinite(d)||d<=0||!Number.isInteger(b.footerHeight)||b.footerHeight<1||b.footerHeight>=b.height||!slateOK){await response.body.cancel();return json('processor_brand_version_pending',503);}
  const final=await identity(env,mid);
  if(!final||final.originalCaption!==src.originalCaption||final.sourceKey!==src.sourceKey||final.revision!==src.revision||final.bytes!==src.bytes){await response.body.cancel();return json('source_changed',409);}
  return new Response(response.body,{status:200,headers:{'content-type':'video/mp4','content-length':String(len),'x-midan-video-metadata':raw,'x-midan-source-revision':src.revision,'cache-control':'no-store','x-content-type-options':'nosniff'}});
 }catch(e){console.log(JSON.stringify({job:'facebook_video_bridge',mid,phase}));return json('video_bridge_'+phase,503);}
}
