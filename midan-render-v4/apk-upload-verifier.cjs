'use strict';
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {inspect}=require('./apk-inspect.cjs');
const MAX=20*1024*1024;
function createUploadVerifier({authenticate,configured,reply},env){
 let busy=false;
 return async function verify(req,res){
  if(req.method!=='POST'||req.url!=='/v1/apk/inspect-upload')return reply(res,404,{error:'not_found'});
  if(!configured(env))return reply(res,503,{error:'verifier_unavailable'});
  if(!/^[a-f0-9]{64}$/.test(req.headers['x-midan-signature']||'')||!/^[a-f0-9]{32}$/.test(req.headers['x-midan-nonce']||''))return reply(res,401,{error:'unauthorized'});
  const length=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(length)||length<1024||length>MAX||req.headers['content-type']!=='application/octet-stream')return reply(res,413,{error:'invalid_size_or_type'});
  if(busy)return reply(res,429,{error:'verifier_busy'});
  busy=true;let dir;
  try{
   const chunks=[];let n=0;
   for await(const b of req){n+=b.length;if(n>length||n>MAX)return reply(res,413,{error:'too_large'});chunks.push(b);}
   if(n!==length)return reply(res,400,{error:'incomplete'});
   const bytes=Buffer.concat(chunks,n);
   if(!authenticate(req,req.url,bytes))return reply(res,401,{error:'unauthorized'});
   if(!bytes.subarray(0,4).equals(Buffer.from([80,75,3,4])))return reply(res,422,{error:'invalid_apk'});
   dir=await fs.mkdtemp(path.join(os.tmpdir(),'midan-inspect-'));const file=path.join(dir,'upload.apk');
   await fs.writeFile(file,bytes,{flag:'wx',mode:0o600});
   const result=await inspect(file);
   return reply(res,200,{...result,bytes:n,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
  }catch(e){return reply(res,['APK_METADATA_INVALID','APK_SIGNATURE_INVALID','APK_VERIFIER_FAILED'].includes(e?.message)?422:503,{error:['APK_METADATA_INVALID','APK_SIGNATURE_INVALID','APK_VERIFIER_FAILED'].includes(e?.message)?e.message:'verifier_unavailable'});}
  finally{busy=false;if(dir)await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});}
 };
}
module.exports={createUploadVerifier};
