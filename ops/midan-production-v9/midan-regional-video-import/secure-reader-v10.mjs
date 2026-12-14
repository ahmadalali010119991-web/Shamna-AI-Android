import {postgres} from './pg.mjs';
import {Buffer} from 'node:buffer';
import {stage} from './regional-parts.mjs';
import {verifiedCompleteMp4} from './complete-mp4-v4.mjs';
const encoder=new TextEncoder();
async function signature(key,path,stamp,nonce,body){
 if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('disabled');
 const k=await crypto.subtle.importKey('raw',encoder.encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,encoder.encode([path,stamp,nonce,body].join('\n')))),b=>b.toString(16).padStart(2,'0')).join('');
}
async function rpc(key,origin,path,data,timeout=18000){
 const body=JSON.stringify(data),stamp=String(Date.now()),nonce=crypto.randomUUID();
 const mac=await signature(key,path,stamp,nonce,body);
 return fetch(origin+path,{method:'POST',headers:{'content-type':'application/json','x-midan-sign':mac,'x-midan-at':stamp,'x-midan-nonce':nonce},body,redirect:'manual',signal:AbortSignal.timeout(timeout)});
}
async function authentic(key,path,get,body){
 const stamp=get('x-midan-at'),nonce=get('x-midan-nonce'),mac=get('x-midan-sign');
 if(!/^[0-9]{13}$/.test(stamp)||Math.abs(Date.now()-Number(stamp))>90000||!/^[a-f0-9-]{36}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(mac))return false;
 const expected=await signature(key,path,stamp,nonce,body);let diff=0;for(let i=0;i<64;i++)diff|=mac.charCodeAt(i)^expected.charCodeAt(i);return diff===0;
}

const origin='https://midan-secure-telegram-reader.onrender.com',path='/internal/reader-v1';
const reply=(state,status=200)=>Response.json({state},{status,headers:{'cache-control':'no-store'}});
export async function readerRoute(r,env){
 const url=new URL(r.url),key=env.MIDAN_READER_BRIDGE_V1,policy=url.pathname==='/reader-policy';
 if(!key||!env.SENDER_DB||r.method!=='POST'||url.search||url.hostname!=='midan-regional-video-import.midan-khabar.workers.dev')return reply('not_found',404);
 let payload={};
 if(policy){
  if(!(Number(r.headers.get('content-length'))>0&&Number(r.headers.get('content-length'))<500))return reply('denied',403);
  const raw=await r.text();
  if(!await authentic(key,url.pathname,k=>r.headers.get(k),raw))return reply('denied',403);
  payload=JSON.parse(raw);
 }else if(!env.TRIGGER_KEY||r.headers.get('authorization')!=='Bearer '+env.TRIGGER_KEY||url.pathname!=='/reader-tick')return reply('not_found',404);
 const sql=postgres(env.SENDER_DB.connectionString,{max:1,fetch_types:false,prepare:false,connect_timeout:6,idle_timeout:4});
 const call=async(op,b={})=>(await sql.unsafe("select midan_dispatch.reader_v10($1::text,$2::text::jsonb) as item",[op,JSON.stringify(b)]))[0]?.item;
 let phase='db';
 try{
  if(policy){
   const item=await call(payload.channel?'allow':'policy',payload);
   return item?Response.json(item,{headers:{'cache-control':'no-store'}}):reply('denied',403);
  }
  const job=await call('claim');
  if(!job){
   const pin=await call('pin');
   if(!pin)return reply('idle');
   phase='pin';
   const p=await rpc(key,origin,path,{op:'pin',channel:pin.channel},85000);
   if(!p.ok){await p.body?.cancel();return reply('pin_'+p.status)}
   phase='pin_parse';const out=await p.json();phase='pin_save';
   if(out.channel!==pin.channel||!/^[1-9][0-9]{0,19}$/.test(out.peerId))return reply('pin_invalid');
   return reply(await call('save_pin',out)?'pinned':'pin_expired');
  }
  const id=job.jobId;
  phase='request';
  const file=await rpc(key,origin,path,{op:'read',id},85000);
  if(file.status!==200){
   await file.body?.cancel();
   if([410,422].includes(file.status))await call('fail',{id,code:String(file.status)});
   return reply('reader_'+file.status);
  }
  phase='proof';
  const proof=JSON.parse(Buffer.from(file.headers.get('x-midan-proof')||'','base64url').toString('utf8'));
  if(proof.jobId!==id||proof.peerId!==job.peerId||proof.sourceKey!==job.sourceKey||proof.sourceId!==job.sourceId||proof.messageId!==job.messageId||proof.bytes!==Number(file.headers.get('content-length'))||proof.bytes<64||proof.bytes>67108864||!proof.duration||!/^[a-f0-9]{64}$/.test(proof.sha256)) {await file.body?.cancel();return reply('mismatch')}
  if(!(await call('policy',{id}))){await file.body?.cancel();return reply('expired')}
  phase='verify';
  const clip=proof.bytes<=20971520?await verifiedCompleteMp4(file):await stage(file,env.STAGED_MEDIA);
  if(clip.sha256!==proof.sha256||clip.size!==proof.bytes)return reply('digest_mismatch');
  phase='storage';
  if(clip.bytes)await env.STAGED_MEDIA.put('regional-original-v1:'+clip.sha256,clip.bytes,{expirationTtl:21900});
  phase='finalize';
  const done=await call('stage',{id,proof});
  if(done?.state!=='staged')return reply('deferred');
  await rpc(key,origin,path,{op:'ack',id}).then(r=>r.body?.cancel()).catch(()=>{});
  return reply('staged')
 }catch(e){return reply('retry_'+phase+(e?.message==='disabled'?'_configuration':e?.name==='TypeError'?'_type':e?.name==='TimeoutError'?'_timeout':'')+(/^[0-9A-Z]{5}$/.test(e?.code)?'_'+e.code:''),503)}
 finally{await sql.end({timeout:1}).catch(()=>{})}
}
