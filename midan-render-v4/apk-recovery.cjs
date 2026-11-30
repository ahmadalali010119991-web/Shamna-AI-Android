'use strict';
// Separate, read-only APK recovery lane. Never publishes or modifies Telegram.
const fs=require('node:fs/promises'),{createReadStream}=require('node:fs');
const os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{fork}=require('node:child_process');
const {pipeline}=require('node:stream/promises');
const {connectBot}=require('./native-reader.cjs');
const {inspect,validIdentity}=require('./apk-inspect.cjs');
const PEER='4321446340',CHANNEL='maydan_alkhabar',MAX=20*1024*1024,HEX=/^[a-f0-9]{64}$/;
const fail=code=>{throw Error(code)};
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function validateApkRef(r){
 if(!r||typeof r!=='object'||Array.isArray(r)||r.channel!==CHANNEL||String(r.peerId)!==PEER||
 !Number.isSafeInteger(r.messageId)||r.messageId<1||r.messageId>=2147483648||
 !Number.isSafeInteger(r.expectedBytes)||r.expectedBytes<1024||r.expectedBytes>MAX)fail('INVALID_APK_REF');
 if(r.expectedEditedAt!=null&&(!Number.isSafeInteger(r.expectedEditedAt)||r.expectedEditedAt<0))fail('INVALID_APK_REVISION');
 if(r.expectedSha256!=null&&!HEX.test(r.expectedSha256))fail('INVALID_APK_HASH');
 return {channel:CHANNEL,peerId:PEER,messageId:r.messageId,expectedBytes:r.expectedBytes,expectedEditedAt:r.expectedEditedAt??null,expectedSha256:r.expectedSha256??null};
}
function apkIdentity(m,r){
 if(!m||m.id!==r.messageId||String(m.peerId?.channelId||'')!==PEER||m.noforwards||m.media?.ttlSeconds)fail('APK_MESSAGE_MISMATCH');
 const d=m.media?.document;
 const a=d?.attributes?.find(x=>x.className==='DocumentAttributeFilename');
 const name=a?.fileName,id=String(d?.id||''),size=Number(d?.size?.toString()),editedAt=m.editDate instanceof Date?Math.floor(m.editDate.getTime()/1000):Number(m.editDate||0);
 if(!d||!Array.isArray(d.attributes)||d.attributes.some(x=>x.className==='DocumentAttributeVideo')||
 typeof name!=='string'||name.length<5||name.length>180||!/[.]apk$/i.test(name)||/[\u0000-\u001f\u007f/\\]/.test(name)||
 !/^[1-9]\d{0,19}$/.test(id)||size!==r.expectedBytes||!Number.isSafeInteger(editedAt)||
 (r.expectedEditedAt!==null&&editedAt!==r.expectedEditedAt))fail('APK_DOCUMENT_MISMATCH');
 return {documentId:id,name,size,editedAt};
}
async function readApk(client,raw,file){
 const r=validateApkRef(raw),entity=await client.getEntity(CHANNEL);
 if(entity?.className!=='Channel'||String(entity.id)!==PEER||entity.noforwards)fail('APK_PEER_MISMATCH');
 const get=async()=>(await client.getMessages(entity,{ids:[r.messageId]}))?.[0];
 const m=await get(),first=apkIdentity(m,r);
 let count=0;const digest=crypto.createHash('sha256'),fd=await fs.open(file,'wx',0o600);let prefix=Buffer.alloc(0);
 try{
  for await(const b of client.iterDownload(m)){
   if(!(b instanceof Uint8Array)||!b.length||count+b.length>first.size)fail('APK_SIZE_MISMATCH');
   if(prefix.length<4)prefix=Buffer.concat([prefix,Buffer.from(b.subarray(0,4-prefix.length))]);
   let off=0;while(off<b.length){const w=await fd.write(b,off,b.length-off);if(!w.bytesWritten)fail('APK_WRITE_FAILED');off+=w.bytesWritten;}
   count+=b.length;digest.update(b);
  }
 }finally{await fd.close();}
 if(count!==first.size||!prefix.equals(Buffer.from([80,75,3,4])))fail('APK_INCOMPLETE_OR_INVALID');
 const last=apkIdentity(await get(),r);if(JSON.stringify(first)!==JSON.stringify(last))fail('APK_CHANGED');
 const sha256=digest.digest('hex');
 if(r.expectedSha256!==null&&r.expectedSha256!==sha256)fail('APK_HASH_MISMATCH');
 return {peerId:PEER,messageId:r.messageId,documentId:first.documentId,editedAt:first.editedAt,name:first.name,bytes:count,sha256,verification:'bytes-only'};
}
const BASELINES=Object.freeze({
 hasibat:{url:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Hasibat-AlLira-v1.8.26.apk',bytes:11980513,pkg:'com.syrianlira.calculator'},
 shamna:{url:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Shamna-AI-v1.7-Hourly-79-Facts.apk',bytes:378517,pkg:'com.shamna.ai'},
 dallalna:{url:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Dallalna-2.apk',bytes:379419,pkg:'com.dallalna.android'}
});
function validateJobRef(r){
 if(r?.kind==='baseline'){
  const b=BASELINES[r.app];if(!Object.hasOwn(BASELINES,r.app)||!b)fail('INVALID_APK_REF');
  return {kind:'baseline',app:r.app,expectedBytes:b.bytes};
 }
 return validateApkRef(r);
}
async function readBaseline(ref,file){
 const b=BASELINES[ref.app],r=await fetch(b.url,{redirect:'error',headers:{accept:'application/octet-stream'},signal:AbortSignal.timeout(45000)});
 if(r.status!==200||!r.body||(r.headers.get('content-length')&&Number(r.headers.get('content-length'))!==b.bytes)){await r.body?.cancel();fail('APK_BASELINE_UNAVAILABLE');}
 const fd=await fs.open(file,'wx',0o600),digest=crypto.createHash('sha256');let n=0;
 try{for await(const chunk of r.body){if(n+chunk.length>b.bytes)fail('APK_SIZE_MISMATCH');let off=0;while(off<chunk.length){const w=await fd.write(chunk,off,chunk.length-off);if(!w.bytesWritten)fail('APK_WRITE_FAILED');off+=w.bytesWritten;}n+=chunk.length;digest.update(chunk);}}finally{await fd.close();}
 if(n!==b.bytes)fail('APK_INCOMPLETE_OR_INVALID');
 return {app:ref.app,source:'approved-existing-catalog',bytes:n,sha256:digest.digest('hex'),verification:'bytes-only'};
}
const known=/^(?:INVALID_APK_REF|INVALID_APK_REVISION|INVALID_APK_HASH|APK_MESSAGE_MISMATCH|APK_DOCUMENT_MISMATCH|APK_PEER_MISMATCH|APK_SIZE_MISMATCH|APK_WRITE_FAILED|APK_INCOMPLETE_OR_INVALID|APK_CHANGED|APK_HASH_MISMATCH|APK_BASELINE_UNAVAILABLE|APK_METADATA_INVALID|APK_SIGNATURE_INVALID|APK_VERIFIER_FAILED)$/;
function safeError(e){return known.test(e?.message||'')?e.message:'APK_READER_UNAVAILABLE';}
async function child(){process.once('message',async ref=>{let client;try{
 let result;if(ref.kind==='baseline'){result=await readBaseline(ref,process.env.MIDAN_APK_OUTPUT);}else{client=await connectBot();result=await readApk(client,ref,process.env.MIDAN_APK_OUTPUT);await client.disconnect();client=null;}
 result.apkIdentity=await inspect(process.env.MIDAN_APK_OUTPUT);if(ref.kind==='baseline'&&result.apkIdentity.packageName!==BASELINES[ref.app].pkg)fail('APK_METADATA_INVALID');
 process.send({ok:true,result},()=>process.disconnect());
 }catch(e){if(client)await client.disconnect().catch(()=>{});process.send({ok:false,error:safeError(e)},()=>process.disconnect());}});}
function createApkRoutes(env,{authenticate,configured,readBody,reply}){
 let active=null,closing=false;
 const view=j=>({jobId:j.id,state:j.state,...(j.result?{result:j.result}:{}),...(j.error?{error:j.error}:{})});
 async function clear(j){if(active!==j||j.streams)return false;clearTimeout(j.timer);active=null;await fs.rm(j.dir,{recursive:true,force:true});return true;}
 function kill(j){try{j.proc?.kill('SIGKILL')}catch{}}
 function expire(j){j.timer=setTimeout(()=>{if(!j.streams)void clear(j).catch(()=>{});else expire(j);},600000);j.timer.unref();}
 async function start(ref,key){
  const j={id:crypto.randomUUID().replace(/-/g,''),key,ref,state:'running',streams:0,proc:null,timer:null,dir:null};active=j;
  try{
   j.dir=await fs.mkdtemp(path.join(os.tmpdir(),'midan-apk-'));j.file=path.join(j.dir,'release.apk');
   if(closing)fail('APK_SHUTDOWN');
   const jobEnv={PATH:process.env.PATH,HOME:j.dir,TMPDIR:j.dir,NODE_ENV:'production',MIDAN_APK_OUTPUT:j.file,
    MIDAN_MT_API_ID:env.MIDAN_MT_API_ID,MIDAN_MT_API_HASH:env.MIDAN_MT_API_HASH,MIDAN_MT_BOT_TOKEN:env.MIDAN_MT_BOT_TOKEN};
   const c=fork(__filename,['--job'],{env:jobEnv,stdio:['ignore','ignore','ignore','ipc']});j.proc=c;
   let result=null,timedOut=false;
   c.on('message',x=>{result=x});c.on('error',()=>{result={ok:false,error:'APK_READER_UNAVAILABLE'}});
   j.timer=setTimeout(()=>{timedOut=true;kill(j)},180000);j.timer.unref();
   c.once('close',async code=>{clearTimeout(j.timer);j.proc=null;try{
    if(timedOut)fail('APK_JOB_TIMEOUT');if(code!==0||result?.ok!==true)fail(result?.error||'APK_READER_UNAVAILABLE');
    const r=result.result,st=await fs.stat(j.file);
    if(!r||(ref.kind==='baseline'?(r.app!==ref.app||r.source!=='approved-existing-catalog'||r.apkIdentity?.packageName!==BASELINES[ref.app].pkg):(r.peerId!==PEER||r.messageId!==ref.messageId))||!validIdentity(r.apkIdentity)||r.bytes!==ref.expectedBytes||!st.isFile()||st.size!==r.bytes||
     !HEX.test(r.sha256||'')||r.verification!=='bytes-only'||(ref.expectedSha256&&r.sha256!==ref.expectedSha256))fail('APK_RESULT_MISMATCH');
    j.result=r;j.state='ready';
   }catch(e){j.state='failed';j.error=['APK_JOB_TIMEOUT','APK_RESULT_MISMATCH'].includes(e?.message)?e.message:safeError(e);await fs.rm(j.dir,{recursive:true,force:true}).catch(()=>{});}
   console.info(JSON.stringify({event:'midan-apk-recovery',mid:ref.messageId??null,app:ref.app??null,state:j.state,error:j.error||null}));expire(j);});
   c.send(ref);return j;
  }catch(e){kill(j);if(j.dir)await fs.rm(j.dir,{recursive:true,force:true}).catch(()=>{});active=null;throw e;}
 }
 async function handle(req,res,pathname){
  const prepare=req.method==='POST'&&pathname==='/v1/apk/prepare';
  const m=/^\/v1\/apk\/jobs\/([a-f0-9]{32})(?:\/(file|ack))?$/.exec(pathname);
  if(!prepare&&!(m&&(req.method==='GET'&&m[2]!=='ack'||req.method==='POST'&&m[2]==='ack')))return reply(res,404,{error:'not_found'});
  const body=await readBody(req);
  if(!authenticate(req,pathname,body))return reply(res,401,{error:'unauthorized'});
  if(!configured(env)||closing)return reply(res,503,{error:'reader_not_configured'});
  if(prepare){
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(res,415,{error:'json_required'});
   let ref;try{ref=validateJobRef(JSON.parse(body.toString('utf8')))}catch(e){return reply(res,400,{error:safeError(e)});}
   const key=hash(JSON.stringify(ref));
   if(active){if(active.key===key)return reply(res,active.state==='running'?202:200,view(active));return reply(res,429,{error:'apk_reader_busy'},{'retry-after':'30'});}
   return reply(res,202,view(await start(ref,key)));
  }
  if(!active||active.id!==m[1])return reply(res,404,{error:'job_not_found'});const j=active;
  if(m[2]==='ack'){if(j.state==='running'||j.streams)return reply(res,409,{error:'job_in_use'});await clear(j);return reply(res,200,{ok:true});}
  if(!m[2])return reply(res,200,view(j));
  if(j.state!=='ready')return reply(res,409,{error:'apk_not_ready'});
  j.streams++;try{res.writeHead(200,{'content-type':'application/octet-stream','content-length':String(j.result.bytes),'cache-control':'no-store','x-content-type-options':'nosniff','x-midan-sha256':j.result.sha256,'x-release-verification':'bytes-only'});await pipeline(createReadStream(j.file),res);}catch{res.destroy();}finally{j.streams--;}
 }
 return {handle,shutdown:async()=>{closing=true;if(active?.state==='running')kill(active);else if(active)await clear(active);}};
}
if(require.main===module&&process.argv.includes('--job'))void child();
module.exports={validateApkRef,validateJobRef,apkIdentity,readApk,createApkRoutes};
