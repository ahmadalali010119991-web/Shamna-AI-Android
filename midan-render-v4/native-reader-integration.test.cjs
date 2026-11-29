'use strict';
const assert=require('node:assert/strict');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');const {createHash}=require('node:crypto');const {execFileSync}=require('node:child_process');
const {readAndPrepare}=require('./native-reader.cjs');const {probe,fastStart}=require('./adaptive-video.cjs');
(async()=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'midan-reader-integration-'));try{
 const file=path.join(dir,'source.mp4');
 execFileSync('ffmpeg',['-v','error','-nostdin','-f','lavfi','-i','testsrc2=size=1280x720:rate=25:duration=5','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=5','-c:v','libx264','-threads','2','-preset','ultrafast','-crf','12','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-movflags','+faststart',file],{timeout:60000});
 const bytes=await fs.readFile(file),ref={channel:'maydan_alkhabar',peerId:'4321446340',messageId:1793,expectedBytes:bytes.length,expectedEditedAt:123,expectedDocumentId:'444'};
 const msg=()=>({id:1793,peerId:{channelId:4321446340n},editDate:123,media:{document:{id:444n,size:BigInt(bytes.length),mimeType:'video/mp4',attributes:[{className:'DocumentAttributeVideo'}]}}});
 const client={getEntity:async()=>({className:'Channel',id:4321446340n}),getMessages:async()=>[msg()],iterDownload:async function*(){for(let i=0;i<bytes.length;i+=65536)yield bytes.subarray(i,i+65536)}};
 const r=await readAndPrepare(client,ref,{targetBytes:600000});try{
  assert.equal(r.mode,'adaptive');assert.equal(r.originalBytes,bytes.length);assert.equal(r.originalSha256,createHash('sha256').update(bytes).digest('hex'));assert.ok(r.bytes<bytes.length);assert.ok(r.bytes<=600000);assert.ok(fastStart(r.file));const out=probe(r.file);assert.equal(out.audio.length,1);assert.ok(Math.abs(out.duration-5)<0.35);assert.equal(out.video.codec_name,'h264');assert.equal(out.audio[0].codec_name,'aac');
  console.log(JSON.stringify({passed:true,realTelegram:false,synthetic:true,originalBytes:bytes.length,bytes:r.bytes,width:r.width,height:r.height,seconds:r.duration}));
 }finally{await r.dispose();}await assert.rejects(fs.stat(r.file),{code:'ENOENT'});
 }finally{await fs.rm(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1;});
