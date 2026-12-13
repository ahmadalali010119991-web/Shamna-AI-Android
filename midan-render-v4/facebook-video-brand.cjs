'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
// Use only canonical identities from the confirmed server-side source record.
function sourcePolicy(key){
 const k=String(key||'');
 if(/^private-source99:[0-9]+$/.test(k))return {allowed:true,private:true};
 return {allowed:/^(?:(?:nahermedia|alkhabour|euphrats-post|d24net):[0-9]+|voice:suhebb0:[0-9]+)$/.test(k),private:false};
}
function dedupKey(key,hash){
 const p=sourcePolicy(key);if(!p.allowed||!/^[a-f0-9]{64}$/.test(hash))throw Error('unapproved_source_or_hash');
 return p.private?'private:'+key:'public:'+hash;
}
function overlaySvg(w,h){
 const s=Math.min(w,h),pad=Math.max(4,Math.round(s*.018)),font=Math.max(9,Math.round(s*.029)),rh=Math.round(font*1.65),iw=Math.round(font*1.05),gap=Math.round(font*.35);
 const wide=w/h>=1.1,handleWidth=Math.ceil(font*12.5),panelW=wide?handleWidth*2+gap*5+iw*2:handleWidth+iw+gap*4;
 const bw=Math.min(w-2*pad,panelW),bx=pad,by=h-pad-rh*(wide?1:2)-gap*2;
 const tx=bx+gap+iw+gap, y1=by+gap+rh*.72, y2=wide?y1:y1+rh, fx=wide?bx+Math.floor(bw/2)+gap:bx+gap;
 const ico=(x,y,kind)=>'<'+'g transform="translate('+x+' '+(y-iw*.86)+') scale('+iw/24+')"><circle cx="12" cy="12" r="11" fill="'+(kind==='tg'?'#249bd7':'#1877f2')+'"/>'+(kind==='tg'?'<path fill="#fff" d="M4 11l15-6-3 14-5-4-3 2 1-5 7-5-9 4z"/>':'<path fill="#fff" d="M14 21v-8h3l.5-3H14V8c0-1 .5-1.5 1.6-1.5H18V4h-3c-3 0-4 1.7-4 4v2H8v3h3v8z"/>')+'</g>';
 const labelW=Math.min(w-2*pad,Math.ceil(font*7.8)),labelX=w-pad-labelW;
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><rect x="'+pad/2+'" y="'+pad/2+'" width="'+(w-pad)+'" height="'+(h-pad)+'" fill="none" stroke="#d9ad54" stroke-width="'+Math.max(1,s*.002)+'"/><rect x="'+labelX+'" y="'+pad+'" width="'+labelW+'" height="'+(rh+gap*2)+'" rx="'+gap+'" fill="#061c35" opacity=".88"/><text x="'+(labelX+labelW/2)+'" y="'+(pad+gap+rh*.72)+'" text-anchor="middle" font-family="DejaVu Sans" font-size="'+font*1.1+'" font-weight="bold" fill="#e5c578">ميدان الخبر</text><rect x="'+bx+'" y="'+by+'" width="'+bw+'" height="'+(rh*(wide?1:2)+gap*2)+'" rx="'+gap+'" fill="#061c35" opacity=".88"/>'+ico(bx+gap,y1,'tg')+'<text x="'+tx+'" y="'+y1+'" font-family="DejaVu Sans" font-size="'+font+'" fill="#e5c578">@maydan_alkhabar</text>'+ico(fx,y2,'fb')+'<text x="'+(fx+iw+gap)+'" y="'+y2+'" font-family="DejaVu Sans" font-size="'+font+'" fill="#e5c578">@maydan.alkhabar</text></svg>';
}
function probe(file){return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{timeout:15000,maxBuffer:1024*1024}));}
async function sha256(file){const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');}
async function brandVideo(input,output,key,{timeout=240000,maxBytes=22*1024*1024}={}){
 if(!sourcePolicy(key).allowed)throw Error('source_not_allowed');
 if(path.resolve(input)===path.resolve(output)||fs.existsSync(output))throw Error('output_must_be_new');
 const before=probe(input),v=before.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic);
 if(!v||!Number.isFinite(+before.format.duration)||+before.format.duration<=0)throw Error('invalid_video');
 const rotation=Number(v.side_data_list?.find(x=>x.rotation!==undefined)?.rotation||0),swap=Math.abs(rotation)%180===90;
 const ow=swap?v.height:v.width,oh=swap?v.width:v.height;
 if(ow<120||oh<120||ow*oh>4096*4096)throw Error('unsupported_dimensions');
 const seconds=Number(before.format.duration),originalBytes=fs.statSync(input).size;
 const audioBps=before.streams.filter(s=>s.codec_type==='audio').reduce((sum,s)=>sum+(Number(s.bit_rate)||128000),0);
 if(!Number.isSafeInteger(maxBytes)||maxBytes<100000||maxBytes>22*1024*1024)throw Error('invalid_size_budget');
 const budgetBps=Math.floor((maxBytes*8/seconds)*.94-audioBps);
 const compactK=Math.min(400,Math.floor(budgetBps/1000));
 const hash=await sha256(input),dir=fs.mkdtempSync(path.join(os.tmpdir(),'midan-fb-video-')),overlay=path.join(dir,'overlay.svg'),temp=path.join(dir,'output.mp4');
 let w,h,quality='normal';
 const encode=(compact,ms)=>{
  const scale=compact?Math.min(1,360/Math.min(ow,oh),640/Math.max(ow,oh)):1;
  w=Math.floor(ow*scale/2)*2;h=Math.floor(oh*scale/2)*2;
  if(w<120||h<120)throw Error('unsupported_dimensions');
  if(compact&&compactK<64)throw Error('audio_or_duration_exceeds_size_budget');
  fs.writeFileSync(overlay,overlaySvg(w,h));fs.rmSync(temp,{force:true});
  const filter='[0:'+v.index+']scale='+w+':'+h+(compact?',fps=15':'')+',setsar=1[base];[base][1:v]overlay=eof_action=repeat:repeatlast=1[out]';
  const rate=compact?['-crf','32','-maxrate',compactK+'k','-bufsize',Math.max(128,compactK*2)+'k']:['-crf','22'];
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-filter_complex_threads','1','-i',input,'-i',overlay,'-filter_complex',filter,'-map','[out]','-map','0:a?','-c:v','libx264','-threads','1','-preset','veryfast',...rate,'-pix_fmt','yuv420p','-c:a','copy','-map_metadata','-1','-movflags','+faststart',temp],{timeout:ms,maxBuffer:1024*1024});
 };
 try{
  const started=Date.now();
  // Keep source dimensions and frame rate unless actual size or time budget requires fallback.
  try{encode(false,originalBytes>12*1024*1024?Math.max(1000,Math.floor(timeout*.55)):Math.max(1000,Math.floor(timeout*.8)));if(fs.statSync(temp).size>maxBytes)throw Error('output_size_budget');}
  catch(e){if(e.message!=='output_size_budget'&&!(originalBytes>12*1024*1024&&(e.code==='ETIMEDOUT'||e.signal==='SIGTERM')))throw e;quality='compact';encode(true,Math.max(1000,timeout-(Date.now()-started)));}
  if(fs.statSync(temp).size>Math.min(24*1024*1024,Math.floor(maxBytes*1.09)))throw Error('output_size_budget');
  const after=probe(temp),diff=Math.abs(+after.format.duration-+before.format.duration),audio=x=>x.streams.filter(s=>s.codec_type==='audio').map(s=>s.codec_name).join(',');
  if(!Number.isFinite(diff)||diff>.25||audio(after)!==audio(before)||after.streams.find(x=>x.codec_type==='video')?.codec_name!=='h264')throw Error('output_validation_failed');
  fs.copyFileSync(temp,output,fs.constants.COPYFILE_EXCL);
  return {sourceKey:key,originalSha256:hash,dedupKey:dedupKey(key,hash),duration:+after.format.duration,width:w,height:h,quality,bytes:fs.statSync(output).size};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={sourcePolicy,dedupKey,overlaySvg,brandVideo};
if(require.main===module){const [input,output,key]=process.argv.slice(2);brandVideo(input,output,key).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1});}
