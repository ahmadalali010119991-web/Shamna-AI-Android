'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const exec=promisify(execFile),MAX=19*1024*1024,MAX_TOTAL=180*1024*1024,HEX=/^[a-f0-9]{64}$/,MAX_SECONDS=3600;
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
async function ff(args,timeout=240000){return exec('ffmpeg',['-hide_banner','-nostdin','-loglevel','error','-y','-threads','1','-filter_threads','1',...args],{timeout,maxBuffer:500000})}
async function inspect(file){const {stdout}=await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{timeout:15000,maxBuffer:500000});const j=JSON.parse(stdout);const v=j.streams.filter(x=>x.codec_type==='video'),a=j.streams.filter(x=>x.codec_type==='audio');if(v.length!==1||a.length>1||v[0].width<2||v[0].height<2||v[0].width*v[0].height>16000000)throw Error('ALBUM_MEDIA_FORMAT');let w=v[0].width,h=v[0].height;const rotation=Number(v[0].side_data_list?.find(x=>Number.isFinite(x.rotation))?.rotation||v[0].tags?.rotate||0);if(Math.abs(rotation)%180===90)[w,h]=[h,w];return {w,h,audio:a.length===1,duration:Number(j.format.duration),codec:v[0].codec_name,format:j.format.format_name,channels:a[0]?.channels||0};}
async function compose(dir,members,{maxBytes=MAX}={}){
 if(!Array.isArray(members)||members.length<2||members.length>10||!members.some(x=>x.kind==='video')||!Number.isSafeInteger(maxBytes)||maxBytes<100000||maxBytes>MAX)throw Error('ALBUM_INPUT');
 const items=[];let total=0,bytesTotal=0;
 for(let i=0;i<members.length;i++){
  const m=members[i];if(!['photo','video'].includes(m.kind)||!HEX.test(m.sha256)||!Number.isSafeInteger(m.bytes)||m.bytes<64||m.bytes>(m.kind==='video'?MAX:8*1024*1024))throw Error('ALBUM_INPUT');
  const file=path.join(dir,'member-'+i),b=await fs.readFile(file);if(b.length!==m.bytes||digest(b)!==m.sha256)throw Error('ALBUM_HASH');bytesTotal+=b.length;if(bytesTotal>MAX_TOTAL)throw Error('ALBUM_TOTAL_SIZE');
  if(m.kind==='photo'&&(b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217))throw Error('ALBUM_PHOTO_FORMAT');
  const p=await inspect(file),duration=m.kind==='photo'?3:p.duration;if(m.kind==='video'&&(!p.format.includes('mp4')||!Number.isFinite(duration)||duration<0.15||p.channels>2))throw Error('ALBUM_VIDEO_FORMAT');
  total+=duration;if(total>MAX_SECONDS)throw Error('ALBUM_TOO_LONG');items.push({...m,file,p,duration});
 }
 const first=items.find(x=>x.kind==='video').p,portrait=first.h>first.w,[w,h]=portrait?[480,854]:[854,480];
 // Reserve 128kbps for stereo audio, 12% for muxing; refuse an impossible quality budget rather than cut.
 const videoRate=Math.min(1000000,Math.floor(maxBytes*8*0.88/total)-128000);
 if(videoRate<180000)throw Error('ALBUM_BUDGET_TOO_LOW');
 const segments=[];
 for(let i=0;i<items.length;i++){
  const x=items[i],out=path.join(dir,'segment-'+i+'.mp4'),isPhoto=x.kind==='photo';
  const base=isPhoto?['-loop','1','-framerate','25','-i',x.file]:['-i',x.file];
  if(isPhoto||!x.p.audio)base.push('-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=48000');
  const scale='scale=w=\'min(iw,'+w+')\':h=\'min(ih,'+h+')\':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=25,format=yuv420p';
  await ff([...base,'-map','0:v:0','-map',isPhoto||!x.p.audio?'1:a:0':'0:a:0','-vf',scale,'-af','apad','-t',x.duration.toFixed(3),'-c:v','libx264','-preset','veryfast','-threads','1','-b:v',String(videoRate),'-maxrate',String(Math.floor(videoRate*1.15)),'-bufsize',String(videoRate*2),'-c:a','aac','-b:a','128k','-ac','2','-ar','48000','-movflags','+faststart',out]);
  const p=await inspect(out);if(!p.audio||p.w!==w||p.h!==h||p.codec!=='h264'||Math.abs(p.duration-x.duration)>.15)throw Error('ALBUM_SEGMENT_INTEGRITY');segments.push({file:out,duration:p.duration});
 }
 const list=path.join(dir,'segments.txt'),output=path.join(dir,'combined.mp4');await fs.writeFile(list,segments.map((_,i)=>"file 'segment-"+i+".mp4'").join('\n')+'\n',{mode:0o600});
 await ff(['-f','concat','-safe','1','-i',list,'-c','copy','-movflags','+faststart',output],60000);
 const b=await fs.readFile(output),p=await inspect(output);if(b.length>maxBytes||!p.audio||p.w!==w||p.h!==h||p.codec!=='h264'||Math.abs(p.duration-total)>Math.max(.35,items.length*.15))throw Error('ALBUM_OUTPUT_INTEGRITY');
 return {file:output,sha256:digest(b),bytes:b.length,duration:p.duration,expectedDuration:total,width:w,height:h,audio:true,photoSeconds:3,members:items.map(x=>({kind:x.kind,sha256:x.sha256,bytes:x.bytes,duration:x.duration,originalAudio:x.p.audio}))};
}
module.exports={compose,inspect,MAX};
