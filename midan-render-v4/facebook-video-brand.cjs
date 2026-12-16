'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
// Use only canonical identities from the confirmed server-side source record.
function sourcePolicy(key){
 const k=String(key||'');
 if(/^private-source99:[0-9]+$/.test(k))return {allowed:true,private:true};
 return {allowed:/^(?:(?:isfmoisy|nahermedia|alkhabour|euphrats-post|d24net):[0-9]+|voice:suhebb0:[0-9]+)$/.test(k),private:false};
}
function dedupKey(key,hash){
 const p=sourcePolicy(key);if(!p.allowed||!/^[a-f0-9]{64}$/.test(hash))throw Error('unapproved_source_or_hash');
 return p.private?'private:'+key:'public:'+hash;
}
// One visual system for all approved sources. Only the end slate is Khabour-specific.
// Detect the white Latin word panel followed by its teal Arabic block.
// Coordinates are measured AFTER ffmpeg autorotation and relative to visible content.
function locate(b,w,h){
 const light=(x,y)=>{let i=3*(w*y+x);return Math.min(b[i],b[i+1],b[i+2])>193};
 const teal=(x,y)=>{let i=3*(w*y+x);return b[i+1]-b[i]>24&&b[i+2]-b[i]>22&&Math.abs(b[i+1]-b[i+2])<38};
 const active=(x,y)=>{let i=3*(w*y+x);return Math.max(b[i],b[i+1],b[i+2])>30};
 function edge(n,m,vertical,reverse){
  for(let a=0;a<n*.4;a++){let k=0,v=reverse?n-1-a:a;
   for(let j=0;j<m;j+=4)if(vertical?active(j,v):active(v,j))k++;
   if(k>m*.025)return a;
  }return 0
 }
 const top=edge(h,w,true,false),left=edge(w,h,false,false),W=w-left-edge(w,h,false,true),H=h-top-edge(h,w,true,true);
 let best=null,score=0;
 for(let d=Math.floor(.13*W);d<=W*.33;d+=2){
  const z=Math.round(d/5.68);if(z<6)continue;
  for(let y=top;y<Math.min(h-z,top+H*.25);y++)for(let x=Math.floor(left+W*.51);x<=left+W-d;x+=2){
   if(!teal(x+Math.floor(d*.94),y+2)||!light(x+Math.floor(d*.2),y+1))continue;
   let a=0,t=0,k=0;
   for(let j=1;j<=16;j++){
    let u=x+Math.floor(d*.68*j/17);
    a+=light(u,y+1)+light(u,y+z-2);
    k+=!light(u,y+(z>>1));
    u=x+Math.floor(d*(.695+.29*j/17));
    t+=teal(u,y+1)+teal(u,y+z-2);
   }
   const q=a+t+k*.65+d/W;
   if(a>=24&&t>=19&&k>=5&&q>score){best={x,y,width:d,height:z};score=q}
  }
 }
 return {best,top,left,W,H};
}
function detect(input,w,h,seconds){
 const dw=420,dh=Math.max(80,Math.round(dw*h/w)),frames=[];
 if(dh>1800)return;
 for(const f of [.08,.37,.73]){
  const b=execFileSync('ffmpeg',['-v','error','-threads','1','-ss',String(Math.max(0,seconds-5.5)*f),'-i',input,'-frames:v','1','-vf','scale='+dw+':'+dh+':flags=area','-pix_fmt','rgb24','-f','rawvideo','-'],{timeout:12000,maxBuffer:3000000});
  if(b.length===dw*dh*3)frames.push(locate(b,dw,dh));
 }
 const hits=frames.map(f=>f.best).filter(Boolean);
 let boxes=hits.filter(a=>hits.filter(b=>Math.abs(a.x-b.x)<dw*.04&&Math.abs(a.y-b.y)<dh*.03).length>=2);
 if(!boxes.length&&hits.length===1)boxes=hits;
 if(!boxes.length){
  if(!frames.length)throw Error('missing_video_frame');
  let {left,top,W,H}=frames[0],r=W/H;
  const y=r<.68?.093:r<1.4?.035:.017;
  boxes=[{x:left+W*(r<.68?.68:r<1.4?.72:.78),y:top+H*y,width:W*(r<.68?.285:r<1.4?.26:.21),height:W*(r<.68?.068:.052)}];
 }
 const x=Math.max(0,Math.min(...boxes.map(b=>b.x))-10),y=Math.max(0,Math.min(...boxes.map(b=>b.y))-5);
 const right=Math.min(dw,Math.max(...boxes.map(b=>b.x+b.width))+9),bottom=Math.min(dh,Math.max(...boxes.map(b=>b.y+b.height))+5);
 return {x:x/dw,y:y/dh,right:right/dw,bottom:bottom/dh,hits:hits.length}
}
function khabourLayout(w,h,box){
 const x=Math.floor(w*(box?.x??.70)),y=Math.floor(h*(box?.y??.03));
 return {x,y,width:Math.ceil(w*(box?.right??.985))-x,height:Math.ceil(h*(box?.bottom??.104))-y};
}
function footer(w,h){return 2*Math.ceil(Math.min(w*.042,h*.055))}
function overlayLayout(w,h,box,bar=footer(w,h)){
 const s=Math.min(w,h),K=khabourLayout(w,h-bar,box),pad=Math.max(2,Math.round(s*.008)),gap=Math.max(2,Math.round(s*.008));
 const bx=0,bw=w,cell=(bw-3*gap)/2;
 const font=Math.max(3,Math.floor(Math.min(bar*.44,(cell-2*gap)/12.5)));
 const iw=Math.ceil(font*1.18),bh=bar,by=h-bh;
 const logoSize=Math.max(1,Math.floor(Math.min(K.height*.68,K.width*.23))),titleFont=Math.max(4,Math.floor(Math.min(K.height*.36,(K.width-logoSize-3*gap)/5.8)));
 return {pad,gap,font,iw,bx,by,bw,bh,cell,tx:K.x,ty:K.y,tw:K.width,th:K.height,logoSize,titleFont};
}
function overlaySvg(w,h,logo,box,bar){
 const L=overlayLayout(w,h,box,bar),{pad,gap,font,iw,bx,by,bw,bh,cell,tx,ty,tw,th,logoSize,titleFont}=L,s=Math.min(w,h);
 const round=Math.min(gap*1.5,th*.12),line=Math.max(.6,s*.0015);
 const lx=tx+gap,ly=ty+(th-logoSize)/2,cx=tx+logoSize+2*gap+(tw-logoSize-3*gap)/2;
 const icon=(x,y,kind)=>'<g transform="translate('+x+' '+y+') scale('+iw/24+')"><circle cx="12" cy="12" r="11" fill="'+(kind==='tg'?'#249bd7':'#1877f2')+'"/>'+(kind==='tg'?'<path fill="#fff" d="M4 11l15-6-3 14-5-4-3 2 1-5 7-5-9 4z"/>':'<path fill="#fff" d="M14 21v-8h3l.5-3H14V8c0-1 .5-1.5 1.6-1.5H18V4h-3c-3 0-4 1.7-4 4v2H8v3h3v8z"/>')+'</g>';
 const item=(i,kind,handle)=>{const x=bx+gap+i*(cell+gap)+Math.max(0,(cell-iw-gap-font*10.7)/2);return icon(x,by+(bh-iw)/2,kind)+'<text x="'+(x+iw+gap)+'" y="'+(by+bh/2+font*.34)+'" font-family="DejaVu Sans" font-weight="bold" font-size="'+font+'" fill="#ffffff">'+handle+'</text>'};
 return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><rect x="'+pad+'" y="'+pad+'" width="'+(w-pad*2)+'" height="'+(h-pad*2)+'" fill="none" stroke="#d9ad54" stroke-width="'+Math.max(1,s*.002)+'"/><rect x="'+tx+'" y="'+ty+'" width="'+tw+'" height="'+th+'" rx="0" fill="#061c35" stroke="#d9ad54" stroke-width="'+line+'"/><image x="'+lx+'" y="'+ly+'" width="'+logoSize+'" height="'+logoSize+'" preserveAspectRatio="xMidYMid meet" xlink:href="data:image/png;base64,'+logo.toString('base64')+'"/><text x="'+cx+'" y="'+(ty+th*.61)+'" font-family="DejaVu Sans" font-size="'+titleFont+'" font-weight="bold" fill="#fff2c8" text-anchor="middle">ميدان الخبر</text><rect x="'+bx+'" y="'+by+'" width="'+bw+'" height="'+bh+'" rx="0" fill="#061c35" fill-opacity="1" stroke="#d9ad54" stroke-width="'+line+'"/><path d="M'+(bx+bw/2)+' '+(by+gap)+'V'+(by+bh-gap)+'" stroke="#d9ad54" stroke-opacity=".6" stroke-width="'+line+'"/>'+item(0,'tg','@maydan_alkhabar')+item(1,'fb','@maydan.alkhabar')+'</svg>';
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
 const khabour=/^alkhabour:[0-9]+$/.test(key);const slateSeconds=khabour?(seconds<=5.5?0:seconds<15?Math.min(3,seconds*.2):5.5):0;
 const endAt=(seconds-slateSeconds).toFixed(6);
 const box=khabour?detect(input,ow,oh,seconds):undefined;
 const logo=fs.readFileSync(logoPath);if(!logo||logo.length<64||logo.length>5*1024*1024||logo.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('approved_logo_missing');
 const audioBps=before.streams.filter(s=>s.codec_type==='audio').reduce((sum,s)=>sum+(Number(s.bit_rate)||128000),0);
 if(!Number.isSafeInteger(maxBytes)||maxBytes<100000||maxBytes>22*1024*1024)throw Error('invalid_size_budget');
 // Bound long renders on the first pass, accounting for the actual AAC output.
 const longRender=seconds>=180 && seconds<=360 && Math.max(ow,oh)<=960 && originalBytes>12*1024*1024;
 const audioBudget=longRender&&slateSeconds?128000*before.streams.filter(s=>s.codec_type==='audio').length:audioBps;
 const budgetBps=Math.floor((maxBytes*8/seconds)*.94-audioBudget);
 const compactK=Math.min(4200,Math.floor(budgetBps/1000));
 const hash=await sha256(input),dir=fs.mkdtempSync(path.join(os.tmpdir(),'midan-fb-video-')),overlay=path.join(dir,'overlay.svg'),temp=path.join(dir,'output.mp4');
 let w,h,barHeight,quality='normal';
 const encode=(compact,ms)=>{
  const scale=compact?Math.min(1,(compactK<550?640:compactK<1300?960:1920)/Math.max(ow,oh)):1;
  w=Math.floor(ow*scale/2)*2;h=Math.floor(oh*scale/2)*2;
  if(w<120||h<120)throw Error('unsupported_dimensions');
  if(compact&&compactK<64)throw Error('audio_or_duration_exceeds_size_budget');
  const ch=h,bar=footer(w,h);barHeight=bar;h+=bar;
  fs.writeFileSync(overlay,overlaySvg(w,h,logo,box,bar));fs.rmSync(temp,{force:true});
  const L=overlayLayout(w,h,box,bar);const roi=(x,y,rw,rh)=>',addroi=x='+x+':y='+y+':w='+rw+':h='+rh+':qoffset=-1/4';
  let filter='[0:'+v.index+']scale='+w+':'+ch+(compact&&compactK<550?',fps=15':'')+',setsar=1,pad=iw:'+h+':0:0:color=0x061c35[base];[base][1:v]overlay=eof_action=repeat:repeatlast=1'+roi(L.tx,L.ty,L.tw,L.th)+roi(L.bx,L.by,L.bw,L.bh)+'[out]';
  const slate=path.join(dir,'end.svg');if(slateSeconds){fs.writeFileSync(slate,khabourSlate(w,h,logo));filter='[0:'+v.index+']scale='+w+':'+ch+(compact&&compactK<550?',fps=15':'')+',setsar=1,pad=iw:'+h+':0:0:color=0x061c35[base];[base][1:v]overlay=eof_action=repeat:repeatlast=1'+roi(L.tx,L.ty,L.tw,L.th)+roi(L.bx,L.by,L.bw,L.bh)+'[branded];[branded][2:v]overlay=enable=\'gte(t,'+endAt+')\':eof_action=repeat:repeatlast=1[out]';}
  const rate=longRender&&!compact&&compactK>=64?['-crf','22','-maxrate',compactK+'k','-bufsize',Math.max(128,compactK*2)+'k']:compact?['-crf','32','-maxrate',compactK+'k','-bufsize',Math.max(128,compactK*2)+'k']:['-crf','22'];
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-filter_complex_threads','1','-i',input,'-i',overlay,...(slateSeconds?['-i',slate]:[]),'-filter_complex',filter,'-map','[out]','-map','0:a?','-c:v','libx264','-threads','1','-preset','superfast',...rate,'-pix_fmt','yuv420p',...(slateSeconds?['-af','volume=0:enable=\'gte(t,'+endAt+')\'','-c:a','aac','-b:a','128k']:['-c:a','copy']),'-map_metadata','-1','-movflags','+faststart',temp],{timeout:ms,maxBuffer:1024*1024});
 };
 try{
  const started=Date.now();
  // Keep source dimensions and frame rate unless actual size or time budget requires fallback.
  try{encode(false,longRender&&compactK>=64?Math.max(1000,timeout-12000):originalBytes>12*1024*1024?Math.max(1000,Math.floor(timeout*.55)):Math.max(1000,Math.floor(timeout*.8)));if(fs.statSync(temp).size>maxBytes)throw Error('output_size_budget');}
  catch(e){if(e.message!=='output_size_budget'&&!(originalBytes>12*1024*1024&&(e.code==='ETIMEDOUT'||e.signal==='SIGTERM')))throw e;if(longRender&&timeout-(Date.now()-started)<30000)throw e;quality='compact';encode(true,Math.max(1000,timeout-(Date.now()-started)));}
  if(fs.statSync(temp).size>Math.min(24*1024*1024,Math.floor(maxBytes*1.09)))throw Error('output_size_budget');
  const after=probe(temp),diff=Math.abs(+after.format.duration-+before.format.duration),audio=x=>x.streams.filter(s=>s.codec_type==='audio').map(s=>s.codec_name).join(',');
  if(!Number.isFinite(diff)||diff>.25||(!khabour&&audio(after)!==audio(before))||(khabour&&after.streams.filter(s=>s.codec_type==='audio').length!==before.streams.filter(s=>s.codec_type==='audio').length)||after.streams.find(x=>x.codec_type==='video')?.codec_name!=='h264')throw Error('output_validation_failed');
  const check=execFileSync('ffmpeg',['-v','error','-ss',String(Math.min(1,seconds*.1)),'-i',temp,'-vf','scale=420:-1','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-'],{timeout:12000,maxBuffer:8000000});
  const rows=check.length/1260;
  if(!Number.isInteger(rows)||!rows)throw Error('empty_output');
  if(khabour&&locate(check,420,rows).best)throw Error('logo_visible');
  let navy=0;
  for(let j=check.length-3780;j<check.length-2520;j+=3)if(check[j]<90&&check[j+2]>check[j]+10)navy++;
  if(navy<190)throw Error('footer_validation');
  fs.copyFileSync(temp,output,fs.constants.COPYFILE_EXCL);
  return {sourceKey:key,originalSha256:hash,dedupKey:dedupKey(key,hash),duration:+after.format.duration,width:w,height:h,quality,layoutVersion:'midan-adaptive-v4',box,footerHeight:barHeight,...(slateSeconds?{brandingVersion:'khabour-end-v1',endSlateSeconds:slateSeconds}:{}),bytes:fs.statSync(output).size};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
module.exports={detect,locate,footer,sourcePolicy,dedupKey,overlayLayout,overlaySvg,khabourLayout,khabourOverlay,khabourSlate,brandVideo};
if(require.main===module){const [input,output,key]=process.argv.slice(2);brandVideo(input,output,key).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1});}
