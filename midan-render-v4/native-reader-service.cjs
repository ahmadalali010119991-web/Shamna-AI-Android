'use strict';
const http=require('node:http'),fs=require('node:fs/promises'),{createReadStream}=require('node:fs');
const os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{fork}=require('node:child_process');
const {pipeline}=require('node:stream/promises');
const {readAndPrepare,validateRef,connectBot,MAX_BYTES,validateAlbumRef,readPrivateAlbumManifest}=require('./native-reader.cjs');
const {createApkRoutes}=require('./apk-recovery.cjs');
const {createAlbumComposeRoutes}=require('./album-compose-routes.cjs');
const {createUploadVerifier}=require('./apk-upload-verifier.cjs');
const {findVideoReceipt,validate:validateVideoReceipt}=require('./native-video-receipt.cjs');
const codes=new Set(['INVALID_REF','UNAPPROVED_REF','INVALID_SIZE','INVALID_DOCUMENT_ID','INVALID_REVISION','MESSAGE_IDENTITY_MISMATCH','NATIVE_VIDEO_REQUIRED','MEDIA_IDENTITY_MISMATCH','RESTRICTED_MEDIA','PEER_IDENTITY_MISMATCH','DOWNLOAD_SIZE_MISMATCH','WRITE_FAILED','DOWNLOAD_INCOMPLETE','DOCUMENT_REPLACED','OUTPUT_PROOF_INVALID','READER_NOT_CONFIGURED','BOT_IDENTITY_MISMATCH','INVALID_VIDEO','OUTPUT_VALIDATION_FAILED','AUDIO_CHANNELS_CHANGED','UNSUPPORTED_EXTRA_MEDIA_TRACKS','NON_SQUARE_PIXELS_REQUIRE_REVIEW']);
const errorCode=e=>codes.has(e?.message)||/^(?:MT_AUTH|MT_IDENTITY|MT_RESOLVE|MT_READ|MT_DOWNLOAD|TRANSCODE)_[A-Z_]{1,60}$/.test(e?.message||'')?e.message:'READER_PROCESS_FAILED';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const hex64=/^[a-f0-9]{64}$/;
const JOB_TIMEOUT=480000,RESULT_TTL=600000;
function configured(env){return env.MIDAN_NATIVE_READER_ENABLED==='1'&&hex64.test(env.MIDAN_READER_HMAC||'')&&/^[1-9]\d{0,10}$/.test(env.MIDAN_MT_API_ID||'')&&/^[a-f0-9]{32}$/i.test(env.MIDAN_MT_API_HASH||'')&&/^\d{5,16}:[A-Za-z0-9_-]{20,}$/.test(env.MIDAN_MT_BOT_TOKEN||'');}
function reply(res,status,data,extra={}){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...extra});res.end(JSON.stringify(data));}
async function readBody(req,limit=4096){const chunks=[];let n=0;for await(const b of req){n+=b.length;if(n>limit)throw Error('BODY_LIMIT');chunks.push(b);}return Buffer.concat(chunks);}
function createAuthenticator(key){const nonces=new Map();return (req,pathname,body)=>{
 if(!hex64.test(key||''))return false;
 const ts=req.headers['x-midan-timestamp'],nonce=req.headers['x-midan-nonce'],sig=req.headers['x-midan-signature'];
 if(typeof ts!=='string'||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>60||typeof nonce!=='string'||!/^[a-f0-9]{32}$/.test(nonce)||typeof sig!=='string'||!hex64.test(sig))return false;
 const now=Date.now();for(const [n,t] of nonces)if(t<now)nonces.delete(n);
 if(nonces.has(nonce)||nonces.size>=4096)return false;
 const expected=crypto.createHmac('sha256',Buffer.from(key,'hex')).update([req.method,pathname,ts,nonce,sha(body)].join('\n')).digest();
 if(!crypto.timingSafeEqual(expected,Buffer.from(sig,'hex')))return false;
 nonces.set(nonce,now+125000);return true;
};}
function publicResult(r){const {file,dispose,...safe}=r;return safe;}
async function worker(){process.once('message',async ref=>{let client;try{
 client=await connectBot();const r=await readAndPrepare(client,ref);await client.disconnect();client=null;
 process.send({ok:true,file:r.file,result:publicResult(r)},()=>process.disconnect());
 }catch(e){if(client)await client.disconnect().catch(()=>{});process.send({ok:false,error:errorCode(e)},()=>process.disconnect());}});}
function createServer(env=process.env){
 const authenticate=createAuthenticator(env.MIDAN_READER_HMAC);let active=null,closing=false,receiptBusy=false,lastReceiptRead=0,receiptJob=null,albumJob=null;
 const apkRoutes=createApkRoutes(env,{authenticate,configured,readBody,reply});
 const albumCompose=createAlbumComposeRoutes({authenticate,configured,readBody,reply},env,()=>active?.state==='running'||receiptBusy);
 const verifyUpload=createUploadVerifier({authenticate,configured,reply},env);
 const safeJob=j=>({jobId:j.id,state:j.state,...(j.error?{error:j.error}:{}),...(j.result?{result:j.result}:{})});
 async function clear(j){if(active!==j||j.streams>0)return false;clearTimeout(j.timer);active=null;await fs.rm(j.dir,{recursive:true,force:true});return true;}
 function stop(j){if(j.proc?.pid){try{process.kill(-j.proc.pid,'SIGKILL')}catch{try{j.proc.kill('SIGKILL')}catch{}}}}
 function scheduleExpiry(j){j.timer=setTimeout(()=>{if(j.streams===0)void clear(j);else scheduleExpiry(j);},RESULT_TTL);j.timer.unref();}
 async function start(ref,key){
  const j={id:crypto.randomUUID().replace(/-/g,''),key,state:'running',streams:0,dir:null,proc:null,timer:null,result:null};active=j;
  try{j.dir=await fs.mkdtemp(path.join(os.tmpdir(),'midan-reader-job-'));if(closing)throw Error('SHUTDOWN');
   const jobEnv={PATH:process.env.PATH,HOME:j.dir,TMPDIR:j.dir,NODE_ENV:'production',MIDAN_MT_API_ID:env.MIDAN_MT_API_ID,MIDAN_MT_API_HASH:env.MIDAN_MT_API_HASH,MIDAN_MT_BOT_TOKEN:env.MIDAN_MT_BOT_TOKEN};
   const c=fork(__filename,['--job'],{env:jobEnv,detached:true,stdio:['ignore','ignore','ignore','ipc']});j.proc=c;let result=null,timedOut=false;
   c.on('message',v=>{result=v});c.on('error',()=>{result={ok:false,error:'WORKER_START_FAILED'}});
   j.timer=setTimeout(()=>{timedOut=true;stop(j)},JOB_TIMEOUT);j.timer.unref();
   c.once('close',async code=>{clearTimeout(j.timer);j.proc=null;try{
    if(timedOut)throw Error('JOB_TIMEOUT');if(code!==0||result?.ok!==true)throw Error(result?.error||'READER_PROCESS_FAILED');
    const r=result.result,file=path.resolve(result.file||''),real=await fs.realpath(file),root=await fs.realpath(j.dir);
    if(!real.startsWith(root+path.sep)||!r||!hex64.test(r.sha256||'')||!hex64.test(r.originalSha256||'')||r.peerId!==ref.peerId||r.messageId!==ref.messageId||r.editedAt!==ref.expectedEditedAt||r.originalBytes!==ref.expectedBytes||(ref.expectedDocumentId!=null&&String(ref.expectedDocumentId)!==r.documentId)||!Number.isSafeInteger(r.bytes)||r.bytes<64||r.bytes>MAX_BYTES)throw Error('RESULT_PROOF_INVALID');
    const st=await fs.stat(real);if(!st.isFile()||st.size!==r.bytes)throw Error('RESULT_SIZE_INVALID');
    j.file=real;j.result=r;j.state='ready';console.info(JSON.stringify({event:'midan-reader-job',state:'ready',mid:ref.messageId,bytes:r.bytes}));
   }catch(e){j.state='failed';j.error=['JOB_TIMEOUT','RESULT_PROOF_INVALID','RESULT_SIZE_INVALID','WORKER_START_FAILED'].includes(e?.message)?e.message:errorCode(e);await fs.rm(j.dir,{recursive:true,force:true}).catch(()=>{});console.info(JSON.stringify({event:'midan-reader-job',state:'failed',mid:ref.messageId,code:j.error}));}scheduleExpiry(j);});
   c.send(ref);return j;
  }catch{stop(j);if(j.dir)await fs.rm(j.dir,{recursive:true,force:true}).catch(()=>{});active=null;throw Error('WORKER_START_FAILED');}
 }
 const server=http.createServer(async(req,res)=>{try{
  const pathname=req.url||'';
  if(pathname.startsWith('/v1/album-compose/'))return await albumCompose.handle(req,res,pathname);
  if(pathname==='/v1/independent-sender'){
   if(closing||active?.state==='running'||receiptBusy)return reply(res,503,{ok:false,stage:'reader_busy'});
   const {handleIndependentSender}=await import('./independent-sender-v1.mjs');
   return await handleIndependentSender(req,res,env,readBody,reply);
  }
  if(pathname==='/v1/apk/inspect-upload')return await verifyUpload(req,res);
  if(pathname.startsWith('/v1/apk/'))return await apkRoutes.handle(req,res,pathname);
  if(req.method==='GET'&&pathname==='/health')return reply(res,200,{ok:true,ready:configured(env),mode:'read-only-adaptive',busy:active?.state==='running'});
  if(req.method==='POST'&&pathname==='/v1/private-album-manifest'){
   const body=await readBody(req);if(!authenticate(req,pathname,body))return reply(res,401,{error:'unauthorized'});
   if(!configured(env)||closing)return reply(res,503,{error:'reader_not_configured'});
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(res,415,{error:'json_required'});
   let query,observation;try{const input=JSON.parse(body.toString('utf8'));observation=input.observation??'0';if(typeof observation!=='string'||!/^\d{1,10}$/.test(observation))throw Error('bad_observation');query=validateAlbumRef(input);}catch{return reply(res,400,{error:'bad_album_ref'});}
   const key=sha(JSON.stringify({query,observation}));
   if(albumJob?.key===key&&(albumJob.state==='running'||albumJob.expiresAt>Date.now())){
    if(albumJob.state==='running')return reply(res,202,{state:'running'});
    return reply(res,albumJob.result?.state==='reader_failed'?503:200,albumJob.result);
   }
   if(receiptBusy||active?.state==='running'||Date.now()-lastReceiptRead<45000)return reply(res,429,{error:'receipt_reader_busy'},{'retry-after':'60'});
   receiptBusy=true;lastReceiptRead=Date.now();let client;
   const job={key,state:'running',expiresAt:0,result:null};albumJob=job;
   const timer=setTimeout(()=>{if(client)void client.disconnect().catch(()=>{});},75000);timer.unref();
   void (async()=>{try{client=await connectBot(env);job.result=await readPrivateAlbumManifest(client,query);}catch{job.result={state:'reader_failed'};}finally{clearTimeout(timer);if(client)await client.disconnect().catch(()=>{});receiptBusy=false;job.state='done';job.expiresAt=Date.now()+180000;}})();
   return reply(res,202,{state:'running'});
  }
  if(req.method==='POST'&&pathname==='/v1/video-receipt'){
   const body=await readBody(req);if(!authenticate(req,pathname,body))return reply(res,401,{error:'unauthorized'});
   if(!configured(env)||closing)return reply(res,503,{error:'reader_not_configured'});
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(res,415,{error:'json_required'});
   let query;try{query=validateVideoReceipt(JSON.parse(body.toString('utf8')));}catch{return reply(res,400,{error:'bad_receipt_ref'});}
   const key=sha(JSON.stringify(query));
   if(receiptJob?.key===key && (receiptJob.state==='running'||receiptJob.expiresAt>Date.now())){
    if(receiptJob.state==='running')return reply(res,202,{state:'running'});
    return reply(res,receiptJob.result?.state==='reader_failed'?503:200,receiptJob.result);
   }
   if(receiptBusy||active?.state==='running'||Date.now()-lastReceiptRead<45000)return reply(res,429,{error:'receipt_reader_busy'},{'retry-after':'60'});
   receiptBusy=true;lastReceiptRead=Date.now();let client;
   const job={key,state:'running',expiresAt:0,result:null};receiptJob=job;
   const timer=setTimeout(()=>{if(client)void client.disconnect().catch(()=>{});},75000);timer.unref();
   void (async()=>{
    try{
     client=await connectBot(env);
     job.result=await findVideoReceipt(client,query);
    }catch{job.result={state:'reader_failed'};}
    finally{clearTimeout(timer);if(client)await client.disconnect().catch(()=>{});receiptBusy=false;job.state='done';job.expiresAt=Date.now()+480000;}
   })();
   return reply(res,202,{state:'running'});
  }
  const m=pathname.match(/^\/v1\/jobs\/([a-f0-9]{32})(?:\/(video|ack))?$/);
  if(!(req.method==='POST'&&pathname==='/v1/prepare')&&!(m&&(req.method==='GET'&&m[2]!=='ack'||req.method==='POST'&&m[2]==='ack')))return reply(res,404,{error:'not_found'});
  const body=await readBody(req);if(!authenticate(req,pathname,body))return reply(res,401,{error:'unauthorized'});
  if(!configured(env)||closing)return reply(res,503,{error:'reader_not_configured'});
  if(pathname==='/v1/prepare'){
   if(albumCompose.busy())return reply(res,429,{error:'reader_busy'},{'retry-after':'60'});
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(res,415,{error:'json_required'});
   let ref;try{const raw=JSON.parse(body.toString('utf8')),v=validateRef(raw);ref={channel:v.channel,peerId:v.peerId,messageId:v.mid,expectedBytes:v.expectedBytes,expectedDocumentId:v.expectedDocumentId,expectedEditedAt:v.expectedEditedAt};}catch(e){return reply(res,400,{error:codes.has(e?.message)?e.message:'INVALID_REF'});}
   const key=sha(JSON.stringify(ref));if(active){if(active.key===key)return reply(res,active.state==='running'?202:200,safeJob(active));return reply(res,429,{error:'reader_busy'},{'retry-after':'30'});}
   return reply(res,202,safeJob(await start(ref,key)));
  }
  if(!active||active.id!==m[1])return reply(res,404,{error:'job_not_found'});const j=active;
  if(m[2]==='ack'){if(j.state==='running'||j.streams>0)return reply(res,409,{error:'job_in_use'});await clear(j);return reply(res,200,{ok:true});}
  if(m[2]!=='video')return reply(res,200,safeJob(j));
  if(j.state!=='ready')return reply(res,409,{error:'video_not_ready'});
  j.streams++;try{res.writeHead(200,{'content-type':'video/mp4','content-length':String(j.result.bytes),'cache-control':'no-store','x-content-type-options':'nosniff','x-midan-sha256':j.result.sha256});await pipeline(createReadStream(j.file),res);}catch{res.destroy();}finally{j.streams--;}
 }catch(e){if(!res.headersSent)reply(res,e?.message==='BODY_LIMIT'?413:503,{error:e?.message==='BODY_LIMIT'?'body_limit':'reader_unavailable'});else res.destroy();}});
 server.requestTimeout=15000;server.headersTimeout=10000;
 server.shutdown=async()=>{closing=true;await albumCompose.shutdown();await apkRoutes.shutdown();if(active?.state==='running'){stop(active);return;}if(active)await clear(active);};
 return server;
}
if(require.main===module){if(process.argv.includes('--job'))void worker();else{const server=createServer();server.listen(Number(process.env.PORT||8080),'0.0.0.0');for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{void server.shutdown();server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),10000).unref();});}}
module.exports={createServer,createAuthenticator,configured};

