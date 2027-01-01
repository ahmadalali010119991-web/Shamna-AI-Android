import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {renderGalleryPhoto} from './gallery-templates.mjs';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const frame=()=>readFile(new URL('./frame.webp',import.meta.url));
const sources=['alkhabour','nahermedia','euphrats-post'];
export function valid(x){
 return sources.includes(x?.source)&&[undefined,'cover','identity'].includes(x.cardRole)&&typeof x.title==='string'&&x.title.trim().length>0&&x.title.length<=600&&typeof x.url==='string'&&/^https:\/\/cdn[0-9]{1,2}\.telesco\.pe\/file\/[a-zA-Z0-9_-]{30,700}\.jpg$/.test(x.url);
}
export async function fetchPhoto(x){
 if(!valid(x))throw Error('invalid');
 const res=await fetch(x.url,{signal:AbortSignal.timeout(6500),redirect:'error'});
 if(!res.ok||!res.body||!/^image\/jpeg/i.test(res.headers.get('content-type')||''))throw Error('unavailable');
 let n=0,parts=[];
 for await(const part of res.body){if((n+=part.length)>4500000)throw Error('size');parts.push(part)}
 return compose(x,Buffer.concat(parts));
}
export async function cropBox(source,bytes){
 const pic=sharp(bytes,{limitInputPixels:12000000});
 const {width:w,height:h,pages}=await pic.metadata();
 if(!sources.includes(source)||pages>1||w<400||h<400)throw Error('unsupported');
 const data=await pic.resize(160,200,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
 const ratio=(y,a,b,p)=>{let n=0;for(let x=a;x<b;x++){let k=(160*y+x)*3;if(p(data[k],data[k+1],data[k+2]))n++}return n/(b-a)};
 const kh=source==='alkhabour',nh=source==='nahermedia';
 const band=kh?((r,g,b)=>g>r+15&&b>r+10&&g<160&&Math.abs(g-b)<42):nh?((r,g,b)=>r>202&&g>202&&b>202):((r,g,b)=>r<35&&g<80&&b<112);
 // Side-by-side speaker and light statement panel. Reject partial matches.
 if(kh&&Math.abs(w/h-1)<.024){
  const light=(r,g,b)=>Math.min(r,g,b)>165;
  const teal=(r,g,b)=>g-r>30&&b-r>24&&Math.abs(g-b)<48;
  const panel=[37,56,81,113,146,173].filter(y=>ratio(y,74,152,light)>.5);
  if(panel.length>=5&&ratio(26,145,155,teal)>.44&&ratio(6,110,140,light)>.6&&ratio(184,87,147,light)<.25)
   return {left:0,top:0,width:Math.floor(w*.449),height:Math.floor(h*.905),statement:true};
  throw Error('layout');
 }
 // Wide standalone photos from the regional channels have no card frame.
 if(w/h>=1.74&&w/h<=1.81){
  for(let y=0;y<200;y++)if(ratio(y,0,160,band)>.84)throw Error('layout');
  return {left:0,top:0,width:w,height:h};
 }
 // Al Khabour uses a second template with cyan headline strips above a charcoal footer.
 if(kh&&w/h>.74&&w/h<.86){
  const cyan=(r,g,b)=>g-r>47&&b-r>45&&Math.abs(g-b)<32&&g>126;
  const dark=(r,g,b)=>Math.max(r,g,b)<72;
  if(ratio(184,8,152,dark)>.72){
   for(let y=88;y<151;y++)if([0,1,2].every(i=>ratio(y+i,15,139,cyan)>.4)){
    return {left:Math.ceil(w*.035),top:Math.ceil(.108*h),width:Math.floor(w*.93),height:Math.floor((y/200-.134)*h)};
   }
   throw Error('layout');
  }
 }
 const rect=(l,t,r,b,corner=null)=>({left:Math.ceil(w*l),top:Math.ceil(h*t),width:Math.floor(w*(r-l)),height:Math.floor(h*(b-t)),corner});
 const white=(r,g,b)=>r>200&&g>200&&b>200;
 const blue=(r,g,b)=>b>g+42&&g>r+35;
 const red=(r,g,b)=>r>140&&r>g+80&&r>b+75;
 if(w/h>.74&&w/h<.86){
  if(kh&&ratio(130,4,156,red)>.7&&ratio(107,4,84,red)>.72&&ratio(45,8,152,red)<.32)
   return rect(.005,.003,.995,.477,'kh');
  if(nh&&ratio(125,1,155,blue)>.82&&ratio(132,4,154,white)>.6){
   // Screenshots retain the original embedded post. Do not isolate its photograph.
   if([5,18,38,53].every(y=>ratio(y,26,125,white)>.5))return rect(.158,.001,.786,.591);
   const institution=ratio(8,19,120,(r,g,b)=>b>r+45&&r<65)>.8&&ratio(86,19,139,white)>.07;
   if(institution)return rect(.10,.003,.846,.581,'institution');
   return rect(.036,.002,.996,.584,'nh');
  }
  if(!kh&&!nh&&ratio(193,2,158,(r,g,b)=>r<38&&g>42&&b>g+12)>.52&&ratio(51,5,155,white)<.5){
   for(let y=124;y<155;y++)if(ratio(y,12,147,blue)>.41)return rect(.183,.004,.994,(y-3)/200);
  }
 }
 let cut=0;
 for(let y=72;y<147;y++)if([0,1,2,3,4,5].every(i=>ratio(y+i,3,157,band)>.72)){cut=y;break}
 if(!cut||w/h<((kh||nh) ? .74:.93)||w/h>((kh||nh) ? .86:1.08))throw Error('layout');
 if(!kh&&!nh){
  for(let y=70;y<cut;y++)if(ratio(y,12,148,(r,g,b)=>b>g+25&&g>r+40)>.55){cut=y;break}
 }
 if(kh&&cut>=96&&cut<=102){
  const diamond=ratio(94,127,136,band)>.61;
  return rect(.014,.002,.985,diamond?.431:cut/200-.006,'kh');
 }
 const [l,t,r,b]=kh?[.022,.003,.635,cut/200-.008]:nh?[.24,.088,.796,cut/200-.046]:[.162,.014,.99,cut/200-.02];
 const box={left:Math.ceil(l*w),top:Math.ceil(t*h),width:Math.floor((r-l)*w),height:Math.floor((b-t)*h)};
 if(box.height<h*.34)throw Error('small');
 return box;
}
export async function compose(x,bytes,portrait=false){
 const box=await cropBox(x.source,bytes);
 const {statement:isStatement,corner,...rect}=box;
 const crop=await sharp(bytes).extract(rect).png().toBuffer();
 if(x.cardRole==='identity')return renderGalleryPhoto(crop,corner,portrait);
 if(isStatement)return statement(x,crop);
 const extra=portrait?314:0,w=1126,h=535+extra;
 const background=await sharp(crop).resize(w,h).blur(34).modulate({brightness:.54}).png().toBuffer();
 const fg=await sharp(crop).resize(w,h,{fit:'inside'}).png().toBuffer();
 const c=createCanvas(1254,1254+extra),g=c.getContext('2d'),base=await loadImage(await frame());
 if(extra){
  g.drawImage(base,0,0,1254,201,0,0,1254,201);
  g.drawImage(base,0,201,1254,535,0,201,1254,h);
  g.drawImage(base,0,736,1254,518,0,736+extra,1254,518);
 }else g.drawImage(base,0,0);
 g.drawImage(await loadImage(background),64,201);
 const img=await loadImage(fg);
 g.drawImage(img,Math.round(627-img.width/2),Math.round(468+extra/2-img.height/2));
 if(corner==='institution'){g.fillStyle='#203765';g.fillRect(Math.round(627+img.width*.465),Math.round(468+extra/2-img.height/2),Math.ceil(img.width*.036),Math.ceil(img.height*.18))}
 if(corner==="nh"){
  const x0=Math.round(627-img.width/2),y0=Math.round(468+extra/2-img.height/2);g.fillStyle="#061c35";g.beginPath();g.moveTo(x0,y0+img.height*.31);g.lineTo(x0+img.width*.066,y0+img.height);g.lineTo(x0,y0+img.height);g.fill();
 }
 if(corner==="kh"||corner==="nh"){
  const x0=Math.round(627-img.width/2),y0=Math.round(468+extra/2-img.height/2);
  const nx=(corner==='kh'?.635:.797),ny=(corner==='kh'?.171:.18);
  const x1=x0+img.width,y1=y0+Math.ceil(ny*img.height),x2=x0+Math.floor(nx*img.width);
  g.fillStyle='#061c35';g.fillRect(x2,y0,x1-x2,y1-y0);
  g.fillStyle='#ffd376';g.fillRect(x2,y1-2,x1-x2,2);
  g.direction='rtl';g.textBaseline='middle';g.textAlign='center';
  g.font='bold 25px "Midan Plex Arabic","Noto Sans Arabic"';g.fillText('ميدان الخبر',(x1+x2)/2,(y0+y1)/2-3,x1-x2-8);
 }
 g.direction='rtl';g.textAlign='center';g.textBaseline='middle';
 if(extra)g.translate(0,extra);
 g.fillStyle='#ffce61';g.font='bold 34px "Midan Plex Arabic","Noto Sans Arabic"';
 g.fillText('ميدان الخبر',627,1050);
 let layout;
 for(let px=58;px>=28;px--){
  g.font='bold '+px+'px "Midan Plex Arabic","Noto Sans Arabic"';
  const lines=[];
  for(const para of x.title.split('\n')){
   let line='';
   for(const chunk of para.match(/\S+\s*|\s+/gu)||[]){
    if(line&&g.measureText(line+chunk).width>1090){lines.push(line);line=''}
    line+=chunk;
   }
   lines.push(line);
  }
  if(lines.length*px*1.35<=181&&lines.every(l=>g.measureText(l).width<=1090)&&lines.join('')===x.title.replaceAll('\n','')){
   layout=lines;
   lines.forEach((s,i)=>{g.fillStyle=i?'#ffda78':'#fff';g.fillText(s,627,870+(i-(lines.length-1)/2)*px*1.35)});
   break;
  }
 }
 if(!layout)throw Error('overflow');
 return sharp(await c.encode('png')).jpeg({quality:92,chromaSubsampling:'4:4:4'}).toBuffer();
}
function fitBlock(g,text,width,height,largest,smallest){
 for(let size=largest;size>=smallest;size--){
  g.font='bold '+size+'px "Midan Plex Arabic","Noto Sans Arabic"';
  const lines=[],step=Math.ceil(size*1.52);
  for(const p of text.split('\n')){
   let line='';
   for(const token of p.match(/\S+\s*|\s+/gu)||[]){
    if(line&&g.measureText(line+token).width>width){lines.push(line);line=''}
    line+=token;
   }
   lines.push(line);
  }
  const used=lines.reduce((n,l)=>n+(l?step:step*.48),0);
  if(used<=height&&lines.join('')===text.replaceAll('\n','')&&lines.every(l=>g.measureText(l).width<=width))return {lines,step,used};
 }
 throw Error('overflow');
}
async function statement(x,crop){
 const c=createCanvas(1254,1568),g=c.getContext('2d'),brand=await loadImage(await frame());
 const bg=g.createLinearGradient(0,0,1254,1568);bg.addColorStop(0,'#13385c');bg.addColorStop(1,'#020d21');
 g.fillStyle=bg;g.fillRect(0,0,1254,1568);
 g.drawImage(brand,0,0,1254,182,0,0,1254,182);
 g.drawImage(brand,0,1114,1254,140,0,1428,1254,140);
 const gold='#ffd376';
 g.fillStyle='#ffc446';g.beginPath();g.moveTo(174,86);g.lineTo(412,86);g.lineTo(369,163);g.lineTo(131,163);g.closePath();g.fill();
 g.direction='rtl';g.textBaseline='middle';g.textAlign='center';g.fillStyle='#041831';
 g.font='bold 41px "Midan Plex Arabic","Noto Sans Arabic"';g.fillText('تصريح',269,119);
 const portrait=await loadImage(crop),ph=Math.round(544*portrait.height/portrait.width);
 g.drawImage(portrait,38,240,544,ph);
 const shade=g.createLinearGradient(0,ph+45,0,ph+240);shade.addColorStop(0,'rgba(4,21,40,0)');shade.addColorStop(1,'#041528');
 g.fillStyle=shade;g.fillRect(38,ph+45,544,195);g.fillStyle='#041528';g.fillRect(38,ph+240,544,1154-ph);
 g.strokeStyle=gold;g.lineWidth=2;g.strokeRect(37,239,546,1156);
 g.fillStyle=gold;g.font='bold 172px Georgia,serif';g.fillText('“',1142,292);
 g.fillRect(635,278,418,2);
 g.direction='rtl';g.textAlign='right';g.fillStyle='#fff';
 const copy=x.body?.trim()||x.title;
 const tail=copy.startsWith(x.title)?copy.slice(x.title.length):'';
 const body=/^\s*[:：\n]/u.test(tail)?tail.replace(/^[\s:：]+/u,'')||x.title:copy;
 const hasCredit=body!==x.title;
 const limit=hasCredit?827:1040;
 const a=fitBlock(g,body,568,limit,54,32);
 let y=345+(limit-a.used)/2;
 for(const l of a.lines){if(l)g.fillText(l,1204,y+a.step*.46);y+=l?a.step:a.step*.48}
 if(hasCredit){
  g.fillStyle=gold;g.fillRect(635,1193,570,2);
  const title=fitBlock(g,x.title,566,182,42,29);
  title.lines.forEach((l,i)=>g.fillText(l,1204,1296-title.used/2+title.step*(i+.42)));
 }
 return sharp(await c.encode('png')).jpeg({quality:93,chromaSubsampling:'4:4:4'}).toBuffer();
}
// Compare complete words without changing the saved article or its social caption.
// Ignore display-only hashtag markers, hashtag word separators and line wrapping.
// Keep all other punctuation and every number. Preserve the original suffix verbatim.
export function studioBody(title,body){
 if(!title||!body||body.startsWith(title))return body;
 const parts=s=>s.replace(/(^|[\s،(])#(\p{Script=Arabic}[\p{L}\p{N}\p{M}_]*)/gu,
    (_,sep,tag)=>sep+' '+tag.replaceAll('_',' ')).matchAll(/[\p{L}\p{M}\p{N}_]+|[^\s]/gu);
 let end=0;
 const actual=parts(body);
 for(const [key] of parts(title)){
  const token=actual.next().value;
  if(!token||key!==token[0])return body;
  end=token.index+token[0].length;
 }
 return end?title+body.slice(end):body;
}
export async function regionalCard(input,attempt=fetchPhoto){
 if(!valid(input))throw Error('invalid');
 const x={...input,body:typeof input.body==='string'&&input.body.trim()&&input.body.length<=5000?input.body:input.title};
 x.body=studioBody(x.title,x.body);
 try{return {bytes:await attempt(x),mode:x.cardRole==='identity'?'album-identity':x.cardRole==='cover'?'album-cover':'photo'}}catch(e){
  // Never substitute a title-only card for an album member.
  if(x.cardRole)throw e;
  const {card,kind}=require('./text-cards.cjs');
  let mode=kind(x),image;
  try{image=await card(x,mode)}catch(e){
   if(e.message!=='overflow')throw e;
   // Full approved caption stays untouched in the publisher.
   mode=mode==='Urgent'?'Urgent':'News';
   image=await card({...x,body:x.title},mode);
  }
  return {bytes:await sharp(image).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer(),mode};
 }
}

export async function dispatchCard(i,bytes,source){
 if(!sources.includes(source)||!Number.isInteger(i.position)||i.position<0||i.position>=i.total||i.total>30||!i.title?.trim()||i.title.length>170)throw Error('studio_input');
 const x={source,title:i.title.trim(),body:i.fullText?.trim()||i.title,cardRole:i.position?'identity':i.total>1?'cover':undefined};
 x.body=studioBody(x.title,x.body);
 let image,mode=x.cardRole||'photo';
 try{image=await compose(x,bytes,true);}
 catch(e){
  if(x.cardRole||!['layout','unsupported','small','overflow'].includes(e?.message))throw e;
  const {card,kind}=require('./text-cards.cjs');
  mode=kind(x);
  try{image=await card(x,mode)}catch(err){if(err.message!=='overflow')throw err;mode='News';image=await card({...x,body:x.title},mode)}
 }
 const jpg=await sharp(image).resize(1080,1350,{fit:'contain',background:'#061c35'}).jpeg({quality:93,chromaSubsampling:'4:4:4'}).toBuffer();
 if(jpg.length<10000||jpg.length>1350000)throw Error('studio_size');
 return {jpg,mode};
}
