'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('node:assert/strict'),{execFileSync}=require('child_process');
const {prepareAdaptiveVideo,plan,probe,TARGET_BYTES}=require('./adaptive-video.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'midan-fixtures-'));
function make(name,size,secs,fast,quality,sound=true){const file=path.join(dir,name);execFileSync('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','testsrc2=size='+size+':rate=25:duration='+secs,...(sound?['-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration='+secs]:[]),'-c:v','libx264','-threads','2','-preset','ultrafast','-crf',String(quality),'-pix_fmt','yuv420p',...(sound?['-c:a','aac','-b:a','96k']:[]),...(fast?['-movflags','+faststart']:[]),file]);return file;}
(async()=>{try{
 const results=[];
 for(const c of [{name:'small.mp4',size:'320x180',seconds:2,fast:true,q:25,target:19000000,expect:'original'},{name:'remux.mp4',size:'320x180',seconds:2,fast:false,q:25,target:19000000,expect:'remux'},{name:'large.mp4',size:'1280x720',seconds:5,fast:true,q:10,target:600000,expect:'adaptive'},{name:'portrait.mp4',size:'720x1280',seconds:3,fast:true,q:10,target:400000,expect:'adaptive'},{name:'silent.mp4',size:'640x360',seconds:3,fast:true,q:10,target:250000,expect:'adaptive',sound:false}]){
  const file=make(c.name,c.size,c.seconds,c.fast,c.q,c.sound!==false);const r=await prepareAdaptiveVideo(file,{targetBytes:c.target});
  try{assert.equal(r.mode,c.expect);assert.equal(probe(file).audio.length,probe(r.file).audio.length);assert.equal(fs.existsSync(file),true);if(r.mode==='original')assert.equal(r.sha256,r.originalSha256);else assert.ok(r.sha256!==r.originalSha256);if(r.mode==='adaptive')assert.ok(r.bytes<r.originalBytes);results.push({case:c.name,mode:r.mode,input:r.originalBytes,output:r.bytes,width:r.width,height:r.height,seconds:r.duration,native:r.requiresNativeDelivery});}finally{r.dispose();}
 }
 const long=plan({width:1920,height:1080,duration:3600,audio:[{channels:2}]});assert.equal(long.qualityFloorApplied,true);assert.ok(long.bitrate>=450);results.push({case:'long-video-plan',cap:long.cap,bitrate:long.bitrate,qualityFloorApplied:true});
 const input=path.join(dir,'large-19mb-target.mp4');
 execFileSync('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','testsrc2=size=1280x720:rate=25:duration=12','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=12','-c:v','libx264','-threads','2','-preset','ultrafast','-b:v','40M','-minrate','40M','-maxrate','40M','-bufsize','40M','-x264-params','nal-hrd=cbr','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart',input],{timeout:120000});
 assert.equal(TARGET_BYTES,18000000,'adaptive default leaves transport headroom');
 const big=await prepareAdaptiveVideo(input);try{assert.ok(big.originalBytes>20000000);assert.ok(big.bytes<=18000000);assert.ok(big.bytes<big.originalBytes);assert.equal(big.mode,'adaptive');assert.ok(Math.abs(big.duration-12)<0.35);assert.equal(big.requiresNativeDelivery,false);results.push({case:'production-target-synthetic',originalBytes:big.originalBytes,bytes:big.bytes,width:big.width,height:big.height,duration:big.duration});}finally{big.dispose();}
 console.log(JSON.stringify(results,null,2));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}})().catch(e=>{console.error(e.message);process.exitCode=1;});
