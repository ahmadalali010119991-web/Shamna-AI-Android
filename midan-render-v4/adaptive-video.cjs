'use strict';
// Isolated file-based processor. It never downloads, publishes, or changes the original.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
// Keep 1 MB of headroom under Telegram's 19 MB upload ceiling. The reader
// may otherwise produce a valid adaptive file that the publisher cannot send.
const TARGET_BYTES=18000000;
const run=(bin,args,timeout=240000,phase='PROCESS')=>{try{return execFileSync(bin,args,{timeout,maxBuffer:2*1024*1024,stdio:['ignore','pipe','pipe']});}catch(e){const kind=e?.code==='ETIMEDOUT'?'TIMEOUT':e?.signal?'SIGNAL':'FAILED';throw Error('TRANSCODE_'+phase+'_'+kind);}};
function probe(file){
 const m=JSON.parse(run('ffprobe',['-v','error','-show_format','-show_streams','-of','json',file],15000,'PROBE'));
 const v=m.streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic),audio=m.streams.filter(s=>s.codec_type==='audio');
 const duration=Number(m.format?.duration),bytes=fs.statSync(file).size;
 if(!v||!Number.isFinite(duration)||duration<=0||!v.width||!v.height||bytes<64)throw Error('INVALID_VIDEO');
 const rotation=Number(v.side_data_list?.find(x=>x.rotation!==undefined)?.rotation||v.tags?.rotate||0);
 const rotated=Math.abs(rotation)%180===90;
 const [n,d]=String(v.avg_frame_rate||'0/1').split('/').map(Number);
 return {video:v,audio,subtitles:m.streams.filter(s=>s.codec_type==='subtitle'),videoCount:m.streams.filter(s=>s.codec_type==='video').length,duration,bytes,width:rotated?v.height:v.width,height:rotated?v.width:v.height,fps:d>0?n/d:0,format:m.format.format_name||''};
}
function fastStart(file){
 const fd=fs.openSync(file,'r'),limit=fs.fstatSync(fd).size,b=Buffer.alloc(16);let off=0,moov=false;
 try{for(let i=0;i<100000&&off+8<=limit;i++){
  if(fs.readSync(fd,b,0,Math.min(16,limit-off),off)<8)return false;
  let size=b.readUInt32BE(0),header=8;const type=b.toString('ascii',4,8);
  if(size===1){if(off+16>limit)return false;const n=b.readBigUInt64BE(8);if(n>BigInt(limit))return false;size=Number(n);header=16;}
  if(size===0)size=limit-off;if(size<header||off+size>limit)return false;
  if(type==='moov')moov=true;if(type==='mdat')return moov;off+=size;
 }return false;}finally{fs.closeSync(fd);}
}
const compatible=m=>m.format.split(',').includes('mp4')&&m.video.codec_name==='h264'&&m.video.pix_fmt==='yuv420p'&&m.audio.every(s=>s.codec_name==='aac');
function plan(m,target=TARGET_BYTES){
 if(!Number.isSafeInteger(target)||target<100000)throw Error('INVALID_TARGET');
 const audioRates=m.audio.map(s=>s.channels>2?192:s.channels===1?64:96),audioK=audioRates.reduce((a,b)=>a+b,0);
 const available=Math.floor(target*8*0.94/m.duration/1000)-audioK;
 const short=Math.min(m.width,m.height);
 const floorFor=s=>s>480?850:s>360?450:300;
 let cap=Math.min(short,720);
 if(cap>480&&available<floorFor(cap))cap=480;
 const minK=floorFor(cap),maxK=cap>480?2500:cap>360?1400:900;
 const bitrate=Math.max(minK,Math.min(maxK,available));
 const ratio=Math.min(1,cap/short,1280/Math.max(m.width,m.height));
 const even=n=>Math.max(2,Math.floor(n/2)*2);
 return {width:even(m.width*ratio),height:even(m.height*ratio),bitrate,audioRates,cap,target,qualityFloorApplied:available<minK};
}
async function sha(file){const h=createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');}
function validate(original,out,file){
 if(!compatible(out)||!fastStart(file)||out.audio.length!==original.audio.length||out.subtitles.length!==original.subtitles.length||out.videoCount!==original.videoCount||Math.abs(out.duration-original.duration)>Math.max(0.35,2/(original.fps||25)))throw Error('OUTPUT_VALIDATION_FAILED');
 for(let i=0;i<out.audio.length;i++)if(out.audio[i].channels!==original.audio[i].channels)throw Error('AUDIO_CHANNELS_CHANGED');
 run('ffmpeg',['-v','error','-xerror','-nostdin','-threads','2','-i',file,'-map','0:'+out.video.index,'-map','0:a?','-f','null','-'],120000,'VERIFY');
}
async function prepareAdaptiveVideo(input,{targetBytes=TARGET_BYTES}={}){
 const source=probe(input);const inputHash=await sha(input);const p=plan(source,targetBytes);
 let dir=null,output=input,mode='original';
 const dispose=()=>{if(dir){fs.rmSync(dir,{recursive:true,force:true});dir=null;}};
 try{
  if(source.bytes<=targetBytes&&compatible(source)&&fastStart(input)){validate(source,source,input);}
  else{
   if(source.videoCount!==1||source.subtitles.some(s=>s.codec_name!=='mov_text'))throw Error('UNSUPPORTED_EXTRA_MEDIA_TRACKS');
   if(source.video.sample_aspect_ratio&&!['1:1','0:1','N/A'].includes(source.video.sample_aspect_ratio))throw Error('NON_SQUARE_PIXELS_REQUIRE_REVIEW');
   dir=fs.mkdtempSync(path.join(os.tmpdir(),'midan-adaptive-'));output=path.join(dir,'video.mp4');
   const args=['-hide_banner','-loglevel','error','-nostdin','-n','-i',input,'-map','0:'+source.video.index,'-map','0:a?','-map','0:s?','-dn'];
   if(source.bytes<=targetBytes&&compatible(source)){
    mode='remux';run('ffmpeg',[...args,'-c','copy','-movflags','+faststart',output],120000,'REMUX');
   }else{
    mode='adaptive';const largeWork=source.duration>60||source.width*source.height*source.duration>40000000;
    const filter=['scale='+p.width+':'+p.height+':flags=bilinear','setsar=1'];if(source.fps>30.01)filter.push('fps=30');
    // Single-pass constrained rate avoids a second full decode/encode on small CPU instances.
    const minK=p.cap>480?850:p.cap>360?450:300;
    const rate=Math.max(minK,Math.floor(p.bitrate*0.94)),buffer=Math.max(150,Math.floor(rate/2));
    const video=['-filter_threads','1','-vf',filter.join(','),'-c:v','libx264','-preset',largeWork?'ultrafast':'superfast','-threads','2','-pix_fmt','yuv420p','-b:v',rate+'k','-maxrate',rate+'k','-bufsize',buffer+'k'];
    const audio=['-c:a','aac',...p.audioRates.flatMap((k,i)=>['-b:a:'+i,k+'k'])];
    run('ffmpeg',[...args,...video,...audio,'-c:s','copy','-movflags','+faststart',output],300000,'ENCODE');
   }
   const out=probe(output);validate(source,out,output);
   if(mode==='adaptive'&&compatible(source)&&fastStart(input)&&out.bytes>=source.bytes){dispose();output=input;mode='original';validate(source,source,input);}
  }
  const out=probe(output),outputHash=output===input?inputHash:await sha(output);
  return {file:output,mode,originalSha256:inputHash,sha256:outputHash,originalBytes:source.bytes,bytes:out.bytes,width:out.width,height:out.height,duration:out.duration,requiresNativeDelivery:out.bytes>targetBytes,qualityFloorApplied:mode==='adaptive'&&p.qualityFloorApplied,dispose};
 }catch(e){dispose();throw e;}
}
module.exports={prepareAdaptiveVideo,plan,probe,fastStart,TARGET_BYTES};
