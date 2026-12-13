'use strict';
const {execFileSync}=require('node:child_process');
const crypto=require('node:crypto'),fs=require('node:fs');
const VERSION='central-dhash7-v1';
const TIMES=[.12,.24,.36,.48,.60,.72,.84];
function bits(frame){
 if(frame.length!==72)throw Error('invalid_frame');
 let out='';for(let y=0;y<8;y++)for(let x=0;x<8;x++)out+=frame[y*9+x]>frame[y*9+x+1]?'1':'0';return out;
}
function informative(frame){const min=Math.min(...frame),max=Math.max(...frame);return max-min>=32;}
function distance(a,b){if(!/^[01]{64}$/.test(a)||!/^[01]{64}$/.test(b))throw Error('invalid_hash');let d=0;for(let i=0;i<64;i++)d+=a[i]!==b[i];return d;}
async function fingerprint(input){
 const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-show_format','-show_streams','-of','json',input],{timeout:15000,maxBuffer:1024*1024}));
 const durationMs=Math.round(Number(meta.format.duration)*1000);if(!Number.isSafeInteger(durationMs)||durationMs<=0)throw Error('invalid_duration');
 const digest=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(input))digest.update(chunk);
 const sha256=digest.digest('hex');
 if(durationMs<2000)return {sha256,durationMs,version:VERSION,frames:null};
 const frames=[];let good=0;
 for(const fraction of TIMES){
  const frame=execFileSync('ffmpeg',['-v','error','-nostdin','-threads','1','-ss',(durationMs*fraction/1000).toFixed(3),'-i',input,'-map','0:v:0','-frames:v','1','-vf','crop=trunc(iw*0.72/2)*2:trunc(ih*0.72/2)*2,scale=9:8:flags=area,format=gray','-f','rawvideo','pipe:1'],{timeout:12000,maxBuffer:4096});
  if(frame.length!==72)return {sha256,durationMs,version:VERSION,frames:null};
  good+=informative(frame);frames.push(bits(frame));
 }
 if(good<7||new Set(frames).size<4)return {sha256,durationMs,version:VERSION,frames:null};
 return {sha256,durationMs,version:VERSION,frames};
}
function near(a,b){
 if(a.sha256===b.sha256)return true;
 if(a.version!==VERSION||b.version!==VERSION||a.frames?.length!==7||b.frames?.length!==7)return false;
 if(Math.abs(a.durationMs-b.durationMs)>Math.max(350,Math.min(a.durationMs,b.durationMs)*.02))return false;
 const distances=a.frames.map((x,i)=>distance(x,b.frames[i]));return distances.filter(d=>d<=5).length>=6&&distances.reduce((s,d)=>s+d,0)<=28;
}
module.exports={fingerprint,near,VERSION};
if(require.main===module)fingerprint(process.argv[2]).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1});
