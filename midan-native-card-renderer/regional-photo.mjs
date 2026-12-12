import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const frame=()=>readFile(new URL('./frame.webp',import.meta.url));
const sources=['alkhabour','nahermedia','euphrats-post'];
export function valid(x){
 return sources.includes(x?.source)&&typeof x.title==='string'&&x.title.trim().length>0&&x.title.length<=600&&typeof x.url==='string'&&/^https:\/\/cdn[0-9]{1,2}\.telesco\.pe\/file\/[a-zA-Z0-9_-]{30,700}\.jpg$/.test(x.url);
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
 let cut=0;
 for(let y=72;y<147;y++)if([0,1,2,3,4,5].every(i=>ratio(y+i,3,157,band)>.72)){cut=y;break}
 if(!cut||w/h<((kh||nh) ? .74:.93)||w/h>((kh||nh) ? .86:1.08))throw Error('layout');
 if(!kh&&!nh){
  for(let y=70;y<cut;y++)if(ratio(y,12,148,(r,g,b)=>b>g+25&&g>r+40)>.55){cut=y;break}
 }
 const [l,t,r,b]=kh?[.022,.003,.635,cut/200-.008]:nh?[.24,.088,.796,cut/200-.046]:[.162,.014,.99,cut/200-.02];
 const box={left:Math.ceil(l*w),top:Math.ceil(t*h),width:Math.floor((r-l)*w),height:Math.floor((b-t)*h)};
 if(box.height<h*.34)throw Error('small');
 return box;
}
export async function compose(x,bytes){
 const box=await cropBox(x.source,bytes);
 const crop=await sharp(bytes).extract(box).png().toBuffer();
 const w=1126,h=535;
 const background=await sharp(crop).resize(w,h).blur(34).modulate({brightness:.54}).png().toBuffer();
 const fg=await sharp(crop).resize(w,h,{fit:'inside'}).png().toBuffer();
 const c=createCanvas(1254,1254),g=c.getContext('2d');
 g.drawImage(await loadImage(await frame()),0,0);
 g.drawImage(await loadImage(background),64,201);
 const img=await loadImage(fg);
 g.drawImage(img,Math.round(627-img.width/2),Math.round(468-img.height/2));
 g.direction='rtl';g.textAlign='center';g.textBaseline='middle';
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
