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
// One visual system for all approved sources. Only the end slate is Khabour-specific.
function khabourLayout(w,h){
 const portrait=h>w,x=Math.floor(w*(portrait?.66:.76)),y=Math.floor(h*(portrait?.085:.025)),right=Math.ceil(w*.99),bottom=Math.ceil(h*(portrait?.155:.115));
 return {x,y,width:right-x,height:bottom-y};
}
function overlayLayout(w,h){
 const s=Math.min(w,h),K=khabourLayout(w,h),pad=Math.max(2,Math.round(s*.008)),gap=Math.max(2,Math.round(s*.008));
 const bx=Math.ceil(w*.075),bw=w-2*bx,cell=(bw-3*gap)/2;
 const font=Math.max(3,Math.floor(Math.min(s*.036,(cell-2*gap)/12.7)));
 const iw=Math.ceil(font*1.12),bh=Math.ceil(font*1.85)+2*gap;
 const by=Math.max(0,h-Math.ceil(h*(h>w?.115:.055))-bh);
 const logoSize=Math.max(1,Math.floor(Math.min(K.height*.68,K.width*.23))),titleFont=Math.max(4,Math.floor(Math.min(K.height*.36,(K.width-logoSize-3*gap)/5.8)));
 return {pad,gap,font,iw,bx,by,bw,bh,cell,tx:K.x,ty:K.y,tw:K.width,th:K.height,logoSize,titleFont};
}
function overlaySvg(w,h,logo){
 const L=overlayLayout(w,h),{pad,gap,font,iw,bx,by,bw,bh,cell,tx,ty,tw,th,logoSize,titleFont}=L,s=Math.min(w,h);
 const round=Math.min(gap*1.5,th*.12),line=Math.max(.6,s*.0015);
 const lx=tx+gap,ly=ty+(th-logoSize)/2,cx=tx+logoSize+2*gap+(tw-logoSize-3*gap)/2;
 const icon=(x,y,kind)=>'<g transform="translate('+x+' '+y+') scale('+iw/24+')"><circle cx="12" cy="12" r="11" fill="'+(kind==='tg'?'#249bd7':'#1877f2')+'"/>'+(kind==='tg'?'<path fill="#fff" d="M4 11l15-6-3 14-5-4-3 2 1-5 7-5-9 4z"/>':'<path fill="#fff" d="M14 21v-8h3l.5-3H14V8c0-1 .5-1.5 1.6-1.5H18V4h-3c-3 0-4 1.7-4 4v2H8v3h3v8z"/>')+'</g>';
 const item=(i,kind,handle)=>{const x=bx+gap+i*(cell+gap);return icon(x,by+(bh-iw)/2,kind)+'<text x="'+(x+iw+gap)+'" y="'+(by+bh/2+font*.34)+'" font-family="DejaVu Sans" font-weight="bold" font-size="'+font+'" fill="#ffffff">'+handle+'</text>'};
 return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><rect x="'+pad+'" y="'+pad+'" width="'+(w-pad*2)+'" height="'+(h-pad*2)+'" fill="none" stroke="#d9ad54" stroke-width="'+Math.max(1,s*.002)+'"/><rect x="'+tx+'" y="'+ty+'" width="'+tw+'" height="'+th+'" rx="'+round+'" fill="#061c35" stroke="#d9ad54" stroke-width="'+line+'"/><image x="'+lx+'" y="'+ly+'" width="'+logoSize+'" height="'+logoSize+'" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,'+logo.toString('base64')+'"/><text x="'+cx+'" y="'+(ty+th*.61)+'" font-family="DejaVu Sans" font-size="'+titleFont+'" font-weight="bold" fill="#fff2c8" text-anchor="middle">ميدان الخبر</text><rect x="'+bx+'" y="'+by+'" width="'+bw+'" height="'+bh+'" rx="'+round+'" fill="#061c35" fill-opacity=".96" stroke="#d9ad54" stroke-width="'+line+'"/><path d="M'+(bx+bw/2)+' '+(by+gap)+'V'+(by+bh-gap)+'" stroke="#d9ad54" stroke-opacity=".6" stroke-width="'+line+'"/>'+item(0,'tg','@maydan_alkhabar')+item(1,'fb','@maydan.alkhabar')+'</svg>';
}
function khabourOverlay(w,h,logo){return overlaySvg(w,h,logo);}
function khabourSlate(w,h,logo){
 const s=Math.min(w,h),size=Math.round(s*.56),x=Math.round((w-size)/2),y=Math.round(h*.45-size/2),font=Math.max(10,Math.round(s*.047));
 return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+w+'" height="'+h+'"><rect width="'+w+'" height="'+h+'" fill="#061c35"/><rect x="'+s*.025+'" y="'+s*.025+'" width="'+(w-s*.05)+'" height="'+(h-s*.05)+'" fill="none" stroke="#d9ad54" stroke-width="'+Math.max(1,s*.003)+'"/><image x="'+x+'" y="'+y+'" width="'+size+'" height="'+size+'" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,'+logo.toString('base64')+'"/><text x="'+w/2+'" y="'+h*.79+'" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="'+font+'" fill="#fff2c8">ميدان الخبر</text><text x="'+w/2+'" y="'+h*.86+'" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="'+font*.65+'" fill="white">@maydan_alkhabar</text><text x="'+w/2+'" y="'+h*.91+'" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="'+font*.65+'" fill="white">@maydan.alkhabar</text></svg>';
}

function probe(file){return JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file],{timeout:15000,maxBuffer:1024*1024}));}
async function sha256(file){const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');}
async function brandVideo(input,output,key,{timeout=240000,maxBytes=22*1024*1024,logoPath=path.join('/tmp','midan-facebook-approved-logo.png')}={}){
 if(!sourcePolicy(key).allowed)throw Error('source_not_allowed');
 if(path.resolve(input)===path.resolve(output)||fs.existsSync(output))throw Error('output_must_be_new');
 const before=probe(input),v=before.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic);
 if(!v||!Number.isFinite(+before.format.duration)||+before.format.duration<=0)throw Error('invalid_video');
 const rotation=Number(v.side_data_list?.find(x=>x.rotation!==undefined)?.rotation||0),swap=Math.abs(rotation)%180===90;
 const ow=swap?v.height:v.width,oh=swap?v.width:v.height;
 if(ow<120||oh<120||ow*oh>4096*4096)throw Error('unsupported_dimensions');
 const seconds=Number(before.format.duration),originalBytes=fs.statSync(input).size;
 const khabour=/^alkhabour:[0-9]+$/.test(key);if(khabour&&seconds<=5.5)throw Error('khabour_clip_too_short');const endAt=(seconds-5.5).toFixed(6);const logo=fs.readFileSync(logoPath);if(!logo||logo.length<64||logo.length>5*1024*1024||logo.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('approved_logo_missing');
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
  fs.writeFileSync(overlay,overlaySvg(w,h,logo));fs.rmSync(temp,{force:true});
  const L=overlayLayout(w,h);const roi=(x,y,rw,rh)=>',addroi=x='+x+':y='+y+':w='+rw+':h='+rh+':qoffset=-1/4';
  let filter='[0:'+v.index+']scale='+w+':'+h+(compact?',fps=15':'')+',setsar=1[base];[base][1:v]overlay=eof_action=repeat:repeatlast=1'+roi(L.tx,L.ty,L.tw,L.th)+roi(L.bx,L.by,L.bw,L.bh)+'[out]';
  const slate=path.join(dir,'end.svg');if(khabour){fs.writeFileSync(slate,khabourSlate(w,h,logo));filter='[0:'+v.index+']scale='+w+':'+h+(compact?',fps=15':'')+',setsar=1[base];[base][1:v]overlay=eof_action=repeat:repeatlast=1'+roi(L.tx,L.ty,L.tw,L.th)+roi(L.bx,L.by,L.bw,L.bh)+'[branded];[branded][2:v]overlay=enable=\'gte(t,'+endAt+')\':eof_action=repeat:repeatlast=1[out]';}
  const rate=compact?['-crf','32','-maxrate',compactK+'k','-bufsize',Math.max(128,compactK*2)+'k']:['-crf','22'];
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-filter_complex_threads','1','-i',input,'-i',overlay,...(khabour?['-i',slate]:[]),'-filter_complex',filter,'-map','[out]','-map','0:a?','-c:v','libx264','-threads','1','-preset','veryfast',...rate,'-pix_fmt','yuv420p',...(khabour?['-af','volume=0:enable=\'gte(t,'+endAt+')\'','-c:a','aac','-b:a','128k']:['-c:a','copy']),'-map_metadata','-1','-movflags','+faststart',temp],{timeout:ms,maxBuffer:1024*1024});
 };
 try{
  const started=Date.now();
  // Keep source dimensions and frame rate unless actual size or time budget requires fallback.
  try{encode(false,originalBytes>12*1024*1024?Math.max(1000,Math.floor(timeout*.55)):Math.max(1000,Math.floor(timeout*.8)));if(fs.statSync(temp).size>maxBytes)throw Error('output_size_budget');}
  catch(e){if(e.message!=='output_size_budget'&&!(originalBytes>12*1024*1024&&(e.code==='ETIMEDOUT'||e.signal==='SIGTERM')))throw e;quality='compact';encode(true,Math.max(1000,timeout-(Date.now()-started)));}
  if(fs.statSync(temp).size>Math.min(24*1024*1024,Math.floor(maxBytes*1.09)))throw Error('output_size_budget');
  const after=probe(temp),diff=Math.abs(+after.format.duration-+before.format.duration),audio=x=>x.streams.filter(s=>s.codec_type==='audio').map(s=>s.codec_name).join(',');
  if(!Number.isFinite(diff)||diff>.25||(!khabour&&audio(after)!==audio(before))||(khabour&&after.streams.filter(s=>s.codec_type==='audio').length!==before.streams.filter(s=>s.codec_type==='audio').length)||after.streams.find(x=>x.codec_type==='video')?.codec_name!=='h264')throw Error('output_validation_failed');
  fs.copyFileSync(temp,output,fs.constants.COPYFILE_EXCL);
  return {sourceKey:key,originalSha256:hash,dedupKey:dedupKey(key,hash),duration:+after.format.duration,width:w,height:h,quality,layoutVersion:'midan-unified-horizontal-v3',...(khabour?{brandingVersion:'khabour-end-v1',endSlateSeconds:5.5}:{}),bytes:fs.statSync(output).size};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={sourcePolicy,dedupKey,overlayLayout,overlaySvg,khabourLayout,khabourOverlay,khabourSlate,brandVideo};
if(require.main===module){const [input,output,key]=process.argv.slice(2);brandVideo(input,output,key).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1});}
