'use strict';
const fs=require('node:fs/promises'),{createReadStream}=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{pipeline}=require('node:stream/promises');
const {compose,MAX}=require('./album-compose.cjs');
const HEX=/^[a-f0-9]{64}$/,MAX_PHOTO=8*1024*1024,MAX_TOTAL=180*1024*1024;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function validateMembers(x,id){
 if(!x||Object.keys(x).sort().join(',')!=='members'||!Array.isArray(x.members)||x.members.length<2||x.members.length>10||!x.members.some(m=>m.kind==='video'))return null;
 let sum=0;const members=[];
 for(const m of x.members){if(!m||Object.keys(m).sort().join(',')!=='bytes,kind,sha256'||!['video','photo'].includes(m.kind)||!HEX.test(m.sha256)||!Number.isSafeInteger(m.bytes)||m.bytes<64||m.bytes>(m.kind==='video'?MAX:MAX_PHOTO))return null;sum+=m.bytes;members.push({kind:m.kind,sha256:m.sha256,bytes:m.bytes});}
 if(sum>MAX_TOTAL||hash(JSON.stringify(members))!==id)return null;
 return members;
}
function createAlbumComposeRoutes({authenticate,configured,readBody,reply},env,otherBusy){
 let active=null,closing=false;
 const safe=j=>({jobId:j.id,state:j.state,missing:j.members.map((_,i)=>i).filter(i=>!j.received.has(i)),...(j.result?{result:j.result}:{}),...(j.error?{error:j.error}:{})});
 async function clear(j){if(active!==j||j.state==='running'||j.streams>0)return false;clearTimeout(j.timer);active=null;await fs.rm(j.dir,{recursive:true,force:true});return true}
 function expiry(j){clearTimeout(j.timer);j.timer=setTimeout(()=>{if(!j.streams&&j.state!=='running')void clear(j);else expiry(j)},20*60*1000);j.timer.unref();}
 async function handle(req,res,pathname){
  const m=/^\/v1\/album-compose\/([a-f0-9]{64})\/(init|member\/(0|[1-9])|start|status|file|ack)$/.exec(pathname);
  if(!m)return reply(res,404,{error:'not_found'});
  if(closing||!configured(env))return reply(res,503,{error:'unavailable'});
  const [,id,op,index]=m,isMember=index!==undefined,isGet=['status','file'].includes(op);
  if(req.method!==(isGet?'GET':'POST'))return reply(res,405,{error:'method'});
  if(!/^\d{10}$/.test(req.headers['x-midan-timestamp']||'')||Math.abs(Date.now()/1000-Number(req.headers['x-midan-timestamp']))>60||!/^[a-f0-9]{32}$/.test(req.headers['x-midan-nonce']||'')||!HEX.test(req.headers['x-midan-signature']||''))return reply(res,401,{error:'unauthorized'});
  const expected=isMember&&active?.id===id?active.members[Number(index)]:null;
  if(isMember&&(!expected||Number(req.headers['content-length'])!==expected.bytes||req.headers['content-type']!=='application/octet-stream'))return reply(res,400,{error:'invalid_member'});
  let body;try{body=await readBody(req,isMember?expected.bytes:4096)}catch{return reply(res,413,{error:'body_limit'})}
  if(!authenticate(req,pathname,body))return reply(res,401,{error:'unauthorized'});
  if(op==='init'){
   let members;try{members=validateMembers(JSON.parse(body.toString('utf8')),id)}catch{}if(!members)return reply(res,400,{error:'invalid_manifest'});
   if(active){if(active.id!==id)return reply(res,429,{error:'album_busy'},{'retry-after':'60'});return reply(res,200,safe(active))}
   const dir=await fs.mkdtemp(path.join(os.tmpdir(),'midan-album-compose-'));active={id,dir,members,received:new Set(),state:'collecting',streams:0};expiry(active);return reply(res,200,safe(active));
  }
  const j=active;if(!j||j.id!==id)return reply(res,404,{error:'job_not_found'});
  if(isMember){
   if(j.state!=='collecting'||body.length!==expected.bytes||hash(body)!==expected.sha256)return reply(res,409,{error:'member_integrity'});
   const i=Number(index),file=path.join(j.dir,'member-'+i);if(!j.received.has(i)){await fs.writeFile(file,body,{mode:0o600});j.received.add(i);}expiry(j);return reply(res,200,safe(j));
  }
  if(op==='start'){
   if(j.state==='running'||j.state==='ready'||j.state==='failed')return reply(res,200,safe(j));
   if(j.received.size!==j.members.length)return reply(res,409,{error:'incomplete'});
   if(otherBusy())return reply(res,429,{error:'reader_busy'},{'retry-after':'60'});
   j.state='running';clearTimeout(j.timer);
   void (async()=>{try{const {file,...r}=await compose(j.dir,j.members);j.file=file;j.result=r;j.state='ready';console.info(JSON.stringify({event:'album_compose_ready',count:j.members.length,bytes:r.bytes}));}catch(e){j.state='failed';j.error=/^ALBUM_[A-Z_]{1,60}$/.test(e?.message||'')?e.message:'ALBUM_COMPOSE_FAILED';console.info(JSON.stringify({event:'album_compose_failed',error:j.error}));}finally{expiry(j)}})();
   return reply(res,202,safe(j));
  }
  if(op==='status')return reply(res,200,safe(j));
  if(op==='ack'){if(j.state!=='ready'&&j.state!=='failed'||j.streams>0)return reply(res,409,{error:'job_in_use'});await clear(j);return reply(res,200,{ok:true});}
  if(j.state!=='ready')return reply(res,409,{error:'not_ready'});
  j.streams++;try{res.writeHead(200,{'content-type':'video/mp4','content-length':String(j.result.bytes),'cache-control':'no-store','x-content-type-options':'nosniff','x-midan-sha256':j.result.sha256});await pipeline(createReadStream(j.file),res);}catch{res.destroy();}finally{j.streams--}
 }
 return {handle,busy:()=>active?.state==='running',shutdown:async()=>{closing=true;if(active&&active.state!=='running')await clear(active)}};
}
module.exports={createAlbumComposeRoutes,validateMembers};
