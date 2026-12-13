'use strict';
const http=require('node:http'),fs=require('node:fs'),fsp=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process'),{promisify}=require('node:util'),{pipeline}=require('node:stream/promises'),{Transform}=require('node:stream');
const {sourcePolicy,brandVideo}=require('./facebook-video-brand.cjs');
const {fingerprint}=require('./video-fingerprint.cjs');
const run=promisify(execFile);
const ROUTE='/v1/facebook-video/prepare',MAX=20*1024*1024,OUT_MAX=48*1024*1024;
function signed(key,source,hash,time,nonce,length){
 return crypto.createHmac('sha256',key).update(['POST',ROUTE,source,hash,time,nonce,String(length)].join('\n')).digest('hex');
}
function same(a,b){return typeof a==='string'&&/^[0-9a-f]{64}$/.test(a)&&crypto.timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'))}
function reply(res,status,code){if(!res.headersSent)res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({state:code}));}
function handler(key){
 let busy=false;const seen=new Map();
 return async function(req,res){
  if(req.method!=='POST'||req.url!==ROUTE)return reply(res,404,'not_found');
  const source=req.headers['x-source-key'],hash=req.headers['x-original-sha256'],time=req.headers['x-request-time'],nonce=req.headers['x-request-nonce'],sig=req.headers['x-request-signature'],length=Number(req.headers['content-length']);
  if(typeof key!=='string'||key.length<32||typeof source!=='string'||!sourcePolicy(source).allowed||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||typeof time!=='string'||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>300000||typeof nonce!=='string'||!/^[a-f0-9]{32}$/.test(nonce)||!Number.isSafeInteger(length)||length<64||length>MAX||req.headers['content-type']!=='video/mp4'||!same(sig,signed(key,source,hash,time,nonce,length))){req.resume();return reply(res,403,'not_authorized');}
  for(const [n,t] of seen)if(Date.now()-t>300000)seen.delete(n);
  if(seen.has(nonce)){req.resume();return reply(res,409,'replay');}
  if(busy||seen.size>=256){req.resume();return reply(res,503,'busy');}
  busy=true;seen.set(nonce,Date.now());let dir;console.info(JSON.stringify({event:'facebook_video_request',bytes:length}));
  try{
   dir=await fsp.mkdtemp(path.join(os.tmpdir(),'midan-fb-http-'));
   const input=path.join(dir,'input.mp4'),output=path.join(dir,'output.mp4');
   let n=0;const digest=crypto.createHash('sha256');
   const limit=new Transform({transform(chunk,enc,cb){n+=chunk.length;if(n>length||n>MAX)return cb(Error('size'));digest.update(chunk);cb(null,chunk);}});
   req.setTimeout(45000,()=>req.destroy(Error('timeout')));
   await pipeline(req,limit,fs.createWriteStream(input,{flags:'wx'}));
   if(n!==length||digest.digest('hex')!==hash)return reply(res,422,'input_mismatch');
   // Separate process: keep legacy HTTP service responsive while FFmpeg works.
   const result=await run(process.execPath,[__filename,'--child',input,output,source,hash],{timeout:270000,maxBuffer:32768,env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:dir,LANG:'C.UTF-8'}});
   const meta=JSON.parse(result.stdout);const size=(await fsp.stat(output)).size;
   if(size<64||size>OUT_MAX||meta.original?.sha256!==hash||meta.branded?.bytes!==size)return reply(res,422,'output_invalid');
   res.writeHead(200,{'content-type':'video/mp4','content-length':size,'cache-control':'no-store','x-midan-video-metadata':Buffer.from(JSON.stringify(meta)).toString('base64url')});
   await pipeline(fs.createReadStream(output),res);
  }catch(e){console.info(JSON.stringify({event:'facebook_video_failed',kind:e?.killed?'timeout':'processing'}));if(!res.headersSent)reply(res,422,'processing_failed');else res.destroy();}
  finally{if(dir)await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});busy=false;}
 };
}
async function child(input,output,source,hash){
 const probe=JSON.parse((await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',input],{timeout:15000,maxBuffer:1048576})).stdout);
 const v=probe.streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);
 // Conservative resource bound for the existing free server. No truncation.
 if(!v||v.width*v.height>3840*2160||!Number.isFinite(+probe.format.duration)||+probe.format.duration<=0||+probe.format.duration>1200)throw Error('resource_bound');
 const original=await fingerprint(input);if(original.sha256!==hash)throw Error('hash_mismatch');
 const branded=await brandVideo(input,output,source,{timeout:200000});
 if(branded.originalSha256!==hash)throw Error('source_changed');
 const h=crypto.createHash('sha256');for await(const b of fs.createReadStream(output))h.update(b);
 console.log(JSON.stringify({original,branded,outputSha256:h.digest('hex')}));
}
function gateway({key,port,legacyPort,legacyCommand,legacyArgs=[],fallback}){
 const prepare=handler(key);
 const server=http.createServer((req,res)=>{
  if(req.url==='/v1/facebook-video/health'&&req.method==='GET')return reply(res,200,'video_ready');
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
if(require.main===module&&process.argv[2]==='--child')child(...process.argv.slice(3)).catch(e=>{console.error('processing_failed');process.exitCode=1});
