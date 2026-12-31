// Dedicated gallery templates. No news title, body, priority or text renderer is accepted.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const brandFrame=()=>readFile(new URL('./frame.webp',import.meta.url));
export const GALLERY_TEMPLATES=Object.freeze({
 landscape:Object.freeze({id:'gallery-landscape-v1',x:32,y:199,w:1190,h:894}),
 portrait:Object.freeze({id:'gallery-portrait-v1',x:52,y:192,w:1150,h:908}),
 square:Object.freeze({id:'gallery-square-v1',x:38,y:195,w:1178,h:900})
});
export function galleryTemplate(width,height){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error('layout');
 const ratio=width/height;
 return ratio>=1.25?GALLERY_TEMPLATES.landscape:ratio<=.8?GALLERY_TEMPLATES.portrait:GALLERY_TEMPLATES.square;
}
export async function renderGalleryPhoto(crop,corner,portrait=false){
 const extra=portrait?314:0;
 const meta=await sharp(crop,{limitInputPixels:12000000}).metadata();
 const t=galleryTemplate(meta.width,meta.height);
 const c=createCanvas(1254,1254+extra),g=c.getContext('2d'),brand=await loadImage(await brandFrame());
 g.fillStyle='#061c35';g.fillRect(0,0,1254,1254+extra);
 // Shared brand artwork only; no legacy headline area is copied.
 g.drawImage(brand,0,0,1254,182,0,0,1254,182);
 g.drawImage(brand,0,1114,1254,140,0,1114+extra,1254,140);
 const {x,y,w}=t,h=t.h+extra;
 // Preserve entire extracted photo; blurred surround never replaces the original.
 const bg=await sharp(crop).resize(w,h,{fit:'cover'}).blur(36).modulate({brightness:.48}).png().toBuffer();
 const fg=await sharp(crop).resize(w,h,{fit:'inside'}).png().toBuffer();
 g.drawImage(await loadImage(bg),x,y);
 const img=await loadImage(fg),x0=Math.round(x+(w-img.width)/2),y0=Math.round(y+(h-img.height)/2);
 g.drawImage(img,x0,y0);
 // Keep existing source-layout corner handling identical to the approved identity renderer.
 if(corner==='kh'||corner==='nh'||corner==='institution'){
  const nx=corner==='kh'?.635:corner==='nh'?.797:.965,ny=corner==='kh'?.171:.18;
  g.fillStyle='#061c35';g.fillRect(x0+Math.floor(nx*img.width),y0,Math.ceil((1-nx)*img.width),Math.ceil(ny*img.height));
  if(portrait&&corner!=='institution'){
   const a=x0+Math.floor(nx*img.width),b=x0+img.width,h0=Math.ceil(ny*img.height);
   g.fillStyle='#ffda78';g.fillRect(a,y0+h0-2,b-a,2);
   g.direction='rtl';g.textAlign='center';g.textBaseline='middle';
   g.font='bold 27px "Midan Plex Arabic","Noto Sans Arabic"';
   g.fillText('ميدان الخبر',(a+b)/2,y0+h0/2-3,b-a-10);
  }
 }
 g.strokeStyle='#d9ad54';g.lineWidth=2;g.strokeRect(x-1,y-1,w+2,h+2);
 return sharp(await c.encode('png')).jpeg({quality:92,chromaSubsampling:'4:4:4'}).toBuffer();
}
