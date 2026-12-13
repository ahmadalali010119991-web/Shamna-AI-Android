'use strict';
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {sourcePolicy,brandVideo}=require('./facebook-video-brand.cjs');
const {fingerprint}=require('./video-fingerprint.cjs');
const MAGIC=Buffer.from('MDV1'),MAX=20*1024*1024;
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
function unpack(buf){
 if(!Buffer.isBuffer(buf)||buf.length<12||buf.length>MAX||!buf.subarray(0,4).equals(MAGIC))throw Error('invalid_group');
 const count=buf.readUInt32BE(4);if(count<2||count>30)throw Error('group_count');
 let pos=8;const clips=[];
 for(let i=0;i<count;i++){
  if(pos+36>buf.length)throw Error('group_truncated');const size=buf.readUInt32BE(pos),hash=buf.subarray(pos+4,pos+36).toString('hex');pos+=36;
  if(size<64||size>MAX||pos+size>buf.length)throw Error('group_size');
  const bytes=buf.subarray(pos,pos+size);pos+=size;
  if(digest(bytes)!==hash||clips.some(x=>x.sha256===hash))throw Error('group_hash_or_duplicate');
  clips.push({sha256:hash,bytes});
 }
 if(pos!==buf.length)throw Error('group_trailing_bytes');return clips;
}
function probe(file){return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{timeout:15000,maxBuffer:1024*1024}));}
function ff(args,timeout){execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin',...args],{timeout,maxBuffer:1024*1024});}
async function mergeGroup(input,output,source,hash){
 if(!sourcePolicy(source).allowed)throw Error('unapproved_source');
 const raw=await fsp.readFile(input);if(digest(raw)!==hash)throw Error('group_hash');
 const clips=unpack(raw),dir=path.dirname(input),files=[],meta=[];let duration=0;
 for(let i=0;i<clips.length;i++){
  const file=path.join(dir,'clip-'+i+'.mp4');await fsp.writeFile(file,clips[i].bytes,{flag:'wx'});const p=probe(file),v=p.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic),seconds=Number(p.format.duration);
  if(!v||!Number.isFinite(seconds)||seconds<=0||v.width*v.height>3840*2160)throw Error('invalid_clip');
  duration+=seconds;if(duration>1200)throw Error('group_duration_limit');files.push(file);meta.push({seconds,audio:p.streams.some(x=>x.codec_type==='audio'),width:v.width,height:v.height});
 }
 // Uniform canvas with no crop, preserve all clips in original order. Audio is
 // normalized to AAC only because independent inputs may use different formats.
 const bitrate=Math.min(4500,Math.floor((20*1024*1024*8/duration*.90-96000)/1000));
 const scale=bitrate<500?Math.min(1,360/Math.min(meta[0].width,meta[0].height),640/Math.max(meta[0].width,meta[0].height)):1;
 const w=Math.floor(meta[0].width*scale/2)*2,h=Math.floor(meta[0].height*scale/2)*2;
 if(bitrate<96)throw Error('group_size_budget');
 const parts=[];
 for(let i=0;i<files.length;i++){
  const normalized=path.join(dir,'normalized-'+i+'.mp4'),m=meta[i];
  const filter='scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=25';
  const args=['-threads','1','-i',files[i]];
  if(!m.audio)args.push('-f','lavfi','-i','anullsrc=r=48000:cl=stereo');
  args.push('-map','0:v:0','-map',m.audio?'0:a:0':'1:a:0','-vf',filter,'-af','aresample=48000,apad','-t',m.seconds.toFixed(6),'-c:v','libx264','-threads','1','-preset','ultrafast','-crf','22','-maxrate',bitrate+'k','-bufsize',bitrate*2+'k','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2','-b:a','96k','-movflags','+faststart',normalized);
  ff(args,Math.max(15000,Math.min(180000,Math.ceil(120000*m.seconds/duration))));
  const nd=Number(probe(normalized).format.duration);if(Math.abs(nd-m.seconds)>.25)throw Error('clip_duration_changed');parts.push(normalized);
 }
 const list=path.join(dir,'concat.txt');await fsp.writeFile(list,parts.map(x=>"file '"+path.basename(x)+"'").join('\n'));
 const merged=path.join(dir,'merged.mp4');ff(['-f','concat','-safe','1','-i',list,'-c','copy','-movflags','+faststart',merged],20000);
 const mergedDuration=Number(probe(merged).format.duration);if(Math.abs(mergedDuration-duration)>Math.max(.4,clips.length*.12))throw Error('group_duration_changed');
 const fp=await fingerprint(merged),branded=await brandVideo(merged,output,source,{timeout:180000});
 if(Math.abs(branded.duration-duration)>Math.max(.5,clips.length*.15))throw Error('group_duration_changed');
 const result=await fsp.readFile(output);
 return {original:{...fp,sha256:hash,groupClips:clips.map(x=>x.sha256)},branded:{...branded,originalSha256:hash,groupClips:clips.length},outputSha256:digest(result)};
}
module.exports={unpack,mergeGroup};
