'use strict';
const http=require('node:http'),fs=require('node:fs'),fsp=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process'),{promisify}=require('node:util'),{pipeline}=require('node:stream/promises'),{Transform}=require('node:stream');
const {sourcePolicy,brandVideo}=require('./facebook-video-brand.cjs');
const {fingerprint}=require('./video-fingerprint.cjs');
const {mergeGroup}=require('./facebook-video-group.cjs');
const run=promisify(execFile);
const ROUTE='/v1/facebook-video/prepare',MAX=64*1024*1024,OUT_MAX=48*1024*1024;
function signed(key,source,hash,time,nonce,length,raw=false,lookup=false){
 return crypto.createHmac('sha256',key).update(['POST',ROUTE,source,hash,time,nonce,String(length),...(raw?['original-v1']:[]),...(lookup?['lookup-v1']:[])].join('\n')).digest('hex');
}
function same(a,b){return typeof a==='string'&&/^[0-9a-f]{64}$/.test(a)&&crypto.timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'))}
function reply(res,status,code){if(!res.headersSent)res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({state:code}));}
function handler(key){
 let busy=false;const seen=new Map(),jobs=new Map();
 const ttl=30*60*1000;
 async function clean(){for(const [id,j] of jobs){if(j.state!=='processing'&&Date.now()-j.updated>(j.state==='failed'?60000:ttl)){jobs.delete(id);await fsp.rm(j.dir,{recursive:true,force:true}).catch(()=>{})}}}
 const cleanup=setInterval(()=>clean().catch(()=>{}),60000);cleanup.unref();
 async function render(j){try{const result=await run(process.execPath,[__filename,j.group?'--group':'--child',j.input,j.output,j.source,j.hash,...(j.raw?['original-v1']:[])],{timeout:840000,maxBuffer:32768,env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:j.dir,LANG:'C.UTF-8'}});j.meta=JSON.parse(result.stdout);j.size=(await fsp.stat(j.output)).size;if(j.size<64||j.size>OUT_MAX||j.meta.original?.sha256!==j.hash||j.meta.branded?.bytes!==j.size)throw Error('output_invalid');j.state='ready';console.info(JSON.stringify({event:'facebook_video_ready',bytes:j.size,layout:j.meta.branded.layoutVersion,elapsedMs:Date.now()-j.updated,detected:j.meta.branded.box?.hits}));}catch(e){j.state='failed';console.info(JSON.stringify({event:'facebook_video_failed',kind:e?.killed?'timeout':(['timeout','footer_validation','logo_visible','output_validation_failed','output_size_budget'].find(t=>t===String(e.stderr||'').trim())||'processing')}));}finally{j.updated=Date.now();await fsp.rm(j.input,{force:true}).catch(()=>{});busy=false;}}
 async function sendReady(j,res){res.writeHead(200,{'content-type':'video/mp4','content-length':j.size,'cache-control':'no-store','x-midan-video-metadata':Buffer.from(JSON.stringify(j.meta)).toString('base64url')});await pipeline(fs.createReadStream(j.output),res);}
 return async function(req,res){
  if(req.method!=='POST'||req.url!==ROUTE)return reply(res,404,'not_found');
  const lookup=req.headers['x-midan-lookup']==='1';
  const raw=req.headers['x-midan-mode']==='original-v1';
  if(raw&&req.headers['x-midan-async']!=='1'){req.resume();return reply(res,403,'not_authorized')}
  const source=req.headers['x-source-key'],hash=req.headers['x-original-sha256'],time=req.headers['x-request-time'],nonce=req.headers['x-request-nonce'],sig=req.headers['x-request-signature'],length=Number(req.headers['content-length']);
  if(typeof key!=='string'||key.length<32||typeof source!=='string'||!sourcePolicy(source).allowed||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||typeof time!=='string'||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>300000||typeof nonce!=='string'||!/^[a-f0-9]{32}$/.test(nonce)||!Number.isSafeInteger(length)||(lookup?(length!==0||req.headers['x-midan-async']!=='1'||req.headers['content-type']!=='video/mp4'):length<64)||length>MAX||(length>20971520&&(source.startsWith('private-source99:')||req.headers['x-midan-async']!=='1'))||!['video/mp4','application/x-midan-video-group'].includes(req.headers['content-type'])||!same(sig,signed(key,source,hash,time,nonce,length,raw,lookup))){req.resume();return reply(res,403,'not_authorized');}
  for(const [n,t] of seen)if(Date.now()-t>300000)seen.delete(n);
  if(seen.has(nonce)){req.resume();return reply(res,409,'replay');}
  const group=req.headers['content-type']==='application/x-midan-video-group',asynchronous=req.headers['x-midan-async']==='1',id=source+':'+hash+(group?':group':'')+(raw?':original-v1':'');if(group){req.resume();return reply(res,422,'multiple_video_attachments_unsupported');}await clean();
  if(asynchronous){const j=jobs.get(id);if(j){seen.set(nonce,Date.now());req.resume();if(j.state==='processing')return reply(res,202,'processing');if(j.state==='failed')return reply(res,422,'processing_failed');try{return await sendReady(j,res)}catch{res.destroy();return}}}
  if(lookup){req.resume();if(seen.size>=256)return reply(res,503,'busy');seen.set(nonce,Date.now());return reply(res,404,'cache_miss');}
  if(busy||seen.size>=256||asynchronous&&jobs.size>=8){res.setHeader('Retry-After','60');req.resume();return reply(res,503,'busy');}
  busy=true;seen.set(nonce,Date.now());let dir;console.info(JSON.stringify({event:'facebook_video_request',bytes:length}));
  try{
   dir=await fsp.mkdtemp(path.join(os.tmpdir(),'midan-fb-http-'));
   const input=path.join(dir,'input.mp4'),output=path.join(dir,'output.mp4');
   let n=0;const digest=crypto.createHash('sha256');
   const limit=new Transform({transform(chunk,enc,cb){n+=chunk.length;if(n>length||n>MAX)return cb(Error('size'));digest.update(chunk);cb(null,chunk);}});
   req.setTimeout(45000,()=>req.destroy(Error('timeout')));
   await pipeline(req,limit,fs.createWriteStream(input,{flags:'wx'}));
   if(n!==length||digest.digest('hex')!==hash)return reply(res,422,'input_mismatch');
   if(asynchronous){const j={dir,input,output,source,hash,group,raw,state:'processing',updated:Date.now()};jobs.set(id,j);dir=null;reply(res,202,'processing');void render(j);return;}
   // Separate process: keep legacy HTTP service responsive while FFmpeg works.
   const result=await run(process.execPath,[__filename,'--child',input,output,source,hash],{timeout:840000,maxBuffer:32768,env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:dir,LANG:'C.UTF-8'}});
   const meta=JSON.parse(result.stdout);const size=(await fsp.stat(output)).size;
   if(size<64||size>OUT_MAX||meta.original?.sha256!==hash||meta.branded?.bytes!==size)return reply(res,422,'output_invalid');
   res.writeHead(200,{'content-type':'video/mp4','content-length':size,'cache-control':'no-store','x-midan-video-metadata':Buffer.from(JSON.stringify(meta)).toString('base64url')});
   await pipeline(fs.createReadStream(output),res);
  }catch(e){console.info(JSON.stringify({event:'facebook_video_failed',kind:e?.killed?'timeout':(['timeout','footer_validation','logo_visible','output_validation_failed','output_size_budget'].find(t=>t===String(e.stderr||'').trim())||'processing')}));if(!res.headersSent)reply(res,422,'processing_failed');else res.destroy();}
  finally{if(dir)await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});if(!(asynchronous&&jobs.get(id)?.state==='processing'))busy=false;}
 };
}
async function child(input,output,source,hash,mode){
 const probe=JSON.parse((await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',input],{timeout:15000,maxBuffer:1048576})).stdout);
 const v=probe.streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);
 // Conservative resource bound for the existing free server. No truncation.
 if(!v||v.width*v.height>3840*2160||!Number.isFinite(+probe.format.duration)||+probe.format.duration<=0||+probe.format.duration>1200)throw Error('resource_bound');
 const original=await fingerprint(input);if(original.sha256!==hash)throw Error('hash_mismatch');
 if(mode==='original-v1'){
  const bytes=(await fsp.stat(input)).size;
  if(bytes>OUT_MAX)throw Error('size_limit');
  await fsp.rename(input,output);
  console.log(JSON.stringify({original,branded:{sourceKey:source,originalSha256:hash,bytes,layoutVersion:'original-v1'},outputSha256:hash}));
  return;
 }
 const branded=await brandVideo(input,output,source,{timeout:720000});
 if(branded.originalSha256!==hash)throw Error('source_changed');
 const h=crypto.createHash('sha256');for await(const b of fs.createReadStream(output))h.update(b);
 console.log(JSON.stringify({original,branded,outputSha256:h.digest('hex')}));
}
function gateway({key,port,legacyPort,legacyCommand,legacyArgs=[],fallback}){
 const prepare=handler(key);
 const server=http.createServer((req,res)=>{
  if(req.url==='/v1/facebook-video/health'&&req.method==='GET'){res.setHeader('x-midan-lookup','1');return reply(res,200,'video_ready');}
  if(req.url===ROUTE)return void prepare(req,res);
  if(!legacyPort)return fallback(req,res);
  const proxy=http.request({hostname:'127.0.0.1',port:legacyPort,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
  proxy.on('error',()=>reply(res,503,'legacy_unavailable'));req.on('aborted',()=>proxy.destroy());res.on('close',()=>proxy.destroy());req.pipe(proxy);
 });
 server.requestTimeout=0;server.headersTimeout=30000;
 if(legacyCommand){
  const proc=spawn(legacyCommand,legacyArgs,{env:{...process.env,PORT:String(legacyPort)},stdio:'inherit'});
  proc.on('error',()=>process.exit(1));proc.on('exit',code=>process.exit(code??1));
  for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{proc.kill(sig);server.close();});
 }
 return server.listen(port,'0.0.0.0');
}
module.exports={handler,signed,gateway,ROUTE};
if(require.main===module&&process.argv[2]==='--child')child(...process.argv.slice(3)).catch(e=>{console.error(e.code==='ETIMEDOUT'?'timeout':(['footer_validation','logo_visible','output_validation_failed','output_size_budget'].includes(e.message)?e.message:'processing_failed'));process.exitCode=1});
if(require.main===module&&process.argv[2]==='--group')mergeGroup(...process.argv.slice(3)).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error('group_processing_failed');process.exitCode=1});
