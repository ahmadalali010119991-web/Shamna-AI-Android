import http from 'node:http';
import {timingSafeEqual,createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Canvas,FontLibrary,loadImage} from 'skia-canvas';
import sharp from 'sharp';
import {createPriceRunner} from './hasibat-render.mjs';
import {warmOriginalFx} from './hasibat-browser.mjs';
import {renderStudioText} from './studio-text.mjs';
import {createTemplate} from './template.mjs';
import {archiveAssetRequestOptions} from './asset-fetch.mjs';

import {fileURLToPath} from 'node:url';
const FIELD_LOGO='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';
const fieldEscape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
async function fieldText(text,{size,width,color,fontfile,fontFamily,align='right'}){
 const layer=await sharp({text:{text:'<span foreground="'+color+'">'+fieldEscape(text)+'</span>',font:fontFamily+' '+size,fontfile,width,align,rgba:true,spacing:9,dpi:72}}).png().toBuffer({resolveWithObject:true});
 if(!layer.info.width||!layer.info.height||layer.info.width>width)throw Error('field_text_geometry');return layer;
}
async function renderFieldPng(input,{fontfile=fileURLToPath(new URL('./Cairo.ttf',import.meta.url)),fontFamily='Cairo Bold'}={}){
 if(!input||Object.keys(input).some(k=>k!=='title')||typeof input.title!=='string'||input.title!==input.title.trim()||input.title.length<10||input.title.length>180||/[\r\n\u202a-\u202e\u2066-\u2069]/u.test(input.title)||/(?:صهيب اليعربي|suhebb0|متداول)/iu.test(input.title))throw Error('field_title_invalid');
 const title=input.title,W=1080,H=900;
 const base=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="900"><rect width="1080" height="900" fill="#06142B"/><rect x="54" y="171" width="972" height="3" fill="#00BDF5"/><rect x="1019" y="192" width="7" height="564" fill="#00BDF5"/><rect x="54" y="774" width="972" height="72" rx="13" fill="#0A2D60"/></svg>');
 let text;for(let size=title.length>145?44:title.length>100?50:60;size>=33;size--){const a=await fieldText(title,{size,width:864,color:'#F4F7FC',fontfile,fontFamily});if(a.info.height<=492){text=a;break}}
 if(!text)throw Error('field_title_overflow');
 const logo=await sharp(Buffer.from(FIELD_LOGO,'base64')).resize(92,92,{fit:'contain',background:'#06142B'}).png().toBuffer();
 const header=await fieldText('أخبار سوريا والعالم',{size:26,width:400,color:'#F0BC55',fontfile,fontFamily,align:'left'});
 const footer=await fieldText('متابعة ميدانية',{size:25,width:340,color:'#F4F7FC',fontfile,fontFamily});
 const handle=await fieldText('@maydan_alkhabar',{size:24,width:400,color:'#00BDF5',fontfile,fontFamily,align:'left'});
 const bytes=await sharp(base).composite([{input:logo,left:934,top:54},{input:header.data,left:54,top:Math.round(112-header.info.height/2)},{input:text.data,left:983-text.info.width,top:Math.round(474-text.info.height/2)},{input:footer.data,left:1002-footer.info.width,top:Math.round(810-footer.info.height/2)},{input:handle.data,left:78,top:Math.round(810-handle.info.height/2)}]).removeAlpha().png({compressionLevel:9,palette:false}).toBuffer();
 const m=await sharp(bytes).metadata();if(m.width!==W||m.height!==H||m.format!=='png'||bytes.length<1000||bytes.length>1350000)throw Error('field_png_integrity');
 return {bytes,width:W,height:H,sha256:createHash('sha256').update(bytes).digest('hex')};
}

let fieldReady=false;
const ROOT='https://midan-archive.midan-khabar.workers.dev';
const TOKEN=process.env.MIDAN_CARD_RENDER_TOKEN||'';
if(!/^[a-f0-9]{64}$/.test(TOKEN))throw Error('render token not configured');
const PORT=Number(process.env.PORT||10000);
const MAX_BYTES=4*1024*1024,MAX_PIXELS=16000000,MAX_BODY=6*1024*1024;
const HASHES=Object.freeze({
 '/assets/midan-plex-regular.ttf':'6f611412270a132bbac838da9259d4c68569b4175f3b3b8fa3fa36a30b56dab9',
 '/assets/midan-plex-semibold.ttf':'597bd5502e5997be4414e4c9c88834b30ff3784250c84f20bce2b20e53ebd467',
 '/assets/icon-192-v2.png':'835d57bac7a146fd44b2d35fe2924471121caf55042fcecd6b3675a89043874f',
 '/source-logos/sana.png':'5652f05ef614820623ea802a331bb00929dc17ae9c81c64c087233e5a774c89a'
});
const OPTIONAL=new Set(['/source-logos/aljazeera.png','/source-logos/suhaib.png','/source-logos/bbc.png']);
const sha=b=>createHash('sha256').update(b).digest('hex');
let init=null,busy=false,ready=false,busyRates=false;
const runPrice=createPriceRunner({
 tryEnter(){if(!ready||busy||busyRates)return false;busyRates=true;return true;},
 leave(){busyRates=false;}
});
const images=new Map();
async function download(p){
 if(!Object.hasOwn(HASHES,p)&&!OPTIONAL.has(p))throw Error('asset_not_allowed');
 const r=await fetch(ROOT+p,archiveAssetRequestOptions());
 if(!r.ok||!r.body)throw Error('asset_http_'+r.status);
 const reader=r.body.getReader(),chunks=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>1500000){await reader.cancel();throw Error('asset_size')}chunks.push(value);}}finally{reader.releaseLock()}
 const b=Buffer.concat(chunks);if(Object.hasOwn(HASHES,p)&&sha(b)!==HASHES[p])throw Error('asset_integrity');
 return b;
}
async function initialize(){
 if(!init)init=(async()=>{
 const [r,s]=await Promise.all([download('/assets/midan-plex-regular.ttf'),download('/assets/midan-plex-semibold.ttf')]);
 const dir=path.join(tmpdir(),'midan-card-fonts');await mkdir(dir,{recursive:true,mode:0o700});
 const files=[path.join(dir,'regular.ttf'),path.join(dir,'semibold.ttf')];await Promise.all([writeFile(files[0],r,{mode:0o600}),writeFile(files[1],s,{mode:0o600})]);
 const {GlobalFonts}=await import('@napi-rs/canvas');
 GlobalFonts.registerFromPath(files[1],'Midan Plex Arabic');
 const fonts=FontLibrary.use('Midan Plex Arabic',files);
 if(!fonts.some(f=>f.weight===400)||!fonts.some(f=>f.weight===600))throw Error('font_registration');
 await Promise.all(['/assets/icon-192-v2.png','/source-logos/sana.png'].map(loadAsset));
 return true;
 })().catch(e=>{init=null;throw e});
 return init;
}
async function decodeImage(bytes,maxPixels=MAX_PIXELS){
 const p=sharp(bytes,{limitInputPixels:maxPixels,failOn:'error'});
 const m=await p.metadata();
 if(!['jpeg','png','webp'].includes(m.format)||!m.width||!m.height||m.width*m.height>maxPixels||(m.pages||1)>1)throw Error('unsupported_image');
 // Convert to PNG without EXIF rotation: same intrinsic orientation as the canonical template.
 const png=await p.png().toBuffer();const img=await loadImage(png);
 return {native:img,naturalWidth:img.width,naturalHeight:img.height};
}
async function loadAsset(p){
 if(!images.has(p))images.set(p,download(p).then(b=>decodeImage(b,1000000)).catch(e=>{images.delete(p);throw e}));
 return images.get(p);
}
function createCanvas(){
 const c=new Canvas(1080,1350);c.gpu=false;const original=c.getContext.bind(c);
 c.getContext=(kind,opts)=>{const g=original(kind,opts),draw=g.drawImage.bind(g);g.drawImage=(im,...args)=>draw(im.native||im,...args);return g};
 return c;
}
function validate(data){
 if(!data||Object.keys(data).some(k=>!['item','photo'].includes(k)))throw Error('invalid_request');
 const {item:i,photo:p}=data;
 if(!i||!p||Object.keys(i).some(k=>!['title','fullText','source','date','sourceUrl','position','total'].includes(k))||Object.keys(p).some(k=>!['base64','sha256'].includes(k)))throw Error('invalid_request');
 for(const [k,n] of [['title',600],['fullText',45000],['source',160],['sourceUrl',2000],['date',40]])if(typeof i[k]!=='string'||i[k].length>n)throw Error('invalid_'+k);
 if(!i.title.trim()||!i.source.trim()||!Number.isFinite(Date.parse(i.date))||!/^https:\/\//.test(i.sourceUrl)||!Number.isInteger(i.position)||!Number.isInteger(i.total)||i.total<1||i.total>30||i.position<0||i.position>=i.total)throw Error('invalid_item');
 if(typeof p.base64!=='string'||p.base64.length>Math.ceil(MAX_BYTES/3)*4||p.base64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.base64)||!/^[a-f0-9]{64}$/.test(p.sha256))throw Error('invalid_photo');
 const bytes=Buffer.from(p.base64,'base64');if(!bytes.length||bytes.length>MAX_BYTES||sha(bytes)!==p.sha256)throw Error('photo_integrity');
 return {i,bytes};
}
async function render(data,studio){
 const {i,bytes}=validate(data);await initialize();
 if(studio){
  const {dispatchCard}=await import('./regional-photo.mjs');
  const {jpg,mode}=await dispatchCard(i,bytes,studio);
  console.info(JSON.stringify({event:'dispatch_studio_rendered',mode,position:i.position}));
  return {jpg,hash:sha(jpg)};
 }
 const photo=await decodeImage(bytes);
 const t=createTemplate({document:{createElement(tag){if(tag!=='canvas')throw Error('unexpected_element');return createCanvas();},fonts:{add(){}}},FontFace:class{async load(){return this}},image:p=>p==='local:photo'?Promise.resolve(photo):loadAsset(p)});
 const r=await t.render({...i,photo:'local:photo'}),main=i.position===0;
 if(r.canvas.width!==1080||r.canvas.height!==1350||!r.layout.photo||main&&r.layout.titleLayout?.lines.join(' ')!==t.clean(i.title)||!main&&(r.layout.kind!=='documentary'||r.title||r.summary))throw Error('layout_integrity');
 const jpg=await r.canvas.toBuffer('jpeg',{quality:0.92});const m=await sharp(jpg).metadata();
 if(m.format!=='jpeg'||m.width!==1080||m.height!==1350||jpg.length>1350000||jpg.length<100)throw Error('jpeg_integrity');
 return {jpg,hash:sha(jpg)};
}
function reply(res,status,obj){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj));}
function authenticated(req){const v=Buffer.from(String(req.headers.authorization||'')),expected=Buffer.from('Bearer '+TOKEN);return v.length===expected.length&&timingSafeEqual(v,expected)}
async function read(req){const parts=[];let n=0;for await(const b of req){n+=b.length;if(n>MAX_BODY)throw Error('request_size');parts.push(b)}return JSON.parse(Buffer.concat(parts).toString('utf8'));}
const server=http.createServer(async(req,res)=>{
 if(req.method==='GET'&&req.url==='/health')return reply(res,ready?200:503,{service:'midan-native-card-renderer',engine:'skia-cpu',browser:false,ready,busy});
 if(req.method==='POST'&&req.url==='/v1/studio/regional-photo'){
  if(!authenticated(req))return reply(res,403,{error:'unauthorized'});
  if(!ready||busy||busyRates)return reply(res,503,{error:'busy'});
  busy=true;
  try{
   const {regionalCard}=await import('./regional-photo.mjs');
   const {bytes,mode}=await regionalCard(await read(req));
   console.info(JSON.stringify({event:mode==='photo'?'regional_photo_verified':'regional_text_verified',mode}));
   res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':bytes.length,'X-Card-SHA256':sha(bytes),'X-Card-Engine':'regional-photo-v1','X-Card-Role':mode==='album-identity'?'identity':mode==='album-cover'?'cover':'legacy','Cache-Control':'no-store'});
   return res.end(bytes);
  }catch(e){const reason=['invalid','size','unavailable','layout','overflow','small'].includes(e.message)?e.message:'unavailable';console.info(JSON.stringify({event:'regional_photo_fallback',reason}));return reply(res,422,{error:reason})}finally{busy=false}
 }
 // Additive recovery presentation: preserve the original Studio canvas and all layout.
 if(req.method==='POST'&&req.url==='/v1/studio/text/jpeg'){
  if(!authenticated(req))return reply(res,403,{error:'unauthorized'});
  if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return reply(res,415,{error:'content_type'});
  if(!ready||busy||busyRates)return reply(res,503,{error:'renderer_busy'});
  busy=true;
  try{
   const a=await renderStudioText(await read(req));
   if(a.width!==1200||a.height!==1500||sha(a.bytes)!==a.sha256)throw Error('studio_input_integrity');
   const {data:bytes,info}=await sharp(a.bytes,{limitInputPixels:1800000,failOn:'error'}).resize(1080,1350,{fit:'inside',withoutEnlargement:true}).flatten({background:'#0a192a'}).jpeg({quality:92,chromaSubsampling:'4:4:4'}).toBuffer({resolveWithObject:true});
   if(info.width!==1080||info.height!==1350||info.format!=='jpeg'||bytes.length<100||bytes.length>1350000||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('studio_jpeg_integrity');
   console.info(JSON.stringify({event:'studio_text_jpeg_verified',width:info.width,height:info.height,bytes:bytes.length}));
   res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':bytes.length,'X-Card-SHA256':sha(bytes),'X-Card-Engine':'midan-studio-text-jpeg-v1','Cache-Control':'no-store'});
   return res.end(bytes);
  }catch{return reply(res,503,{error:'studio_card_unavailable'});}finally{busy=false}
 }
 if(req.method==='POST'&&req.url==='/v1/studio/text'){
  if(!authenticated(req))return reply(res,403,{error:'unauthorized'});
  if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return reply(res,415,{error:'content_type'});
  if(!ready||busy||busyRates)return reply(res,503,{error:'renderer_busy'});
  busy=true;
  try{
   const a=await renderStudioText(await read(req));
   console.info(JSON.stringify({event:'studio_text_verified',width:a.width,height:a.height,fontPx:a.fontPx}));
   res.writeHead(200,{'Content-Type':'image/png','Content-Length':a.bytes.length,'X-Card-SHA256':a.sha256,'X-Card-Engine':'midan-studio-text-v1','X-Card-Width':String(a.width),'X-Card-Height':String(a.height),'Cache-Control':'no-store'});
   return res.end(a.bytes);
  }catch(e){const reason=String(e?.message||'');console.info(JSON.stringify({event:'studio_text_failed',reason:/^[a-z0-9_]{1,60}$/.test(reason)?reason:'render_failed'}));return reply(res,503,{error:'studio_card_unavailable'});}finally{busy=false}
 }
 if(req.method==='POST'&&req.url==='/v1/studio/field/png'){
  if(!authenticated(req))return reply(res,403,{error:'unauthorized'});
  if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return reply(res,415,{error:'content_type'});
  if(!ready||!fieldReady||busy||busyRates)return reply(res,503,{error:'renderer_busy'});
  busy=true;
  try{
   const a=await renderFieldPng(await read(req));
   res.writeHead(200,{'Content-Type':'image/png','Content-Length':a.bytes.length,'X-Card-SHA256':a.sha256,'X-Card-Engine':'midan-field-png-v1','Cache-Control':'no-store'});
   return res.end(a.bytes);
  }catch(e){return reply(res,422,{error:'field_card_unavailable'});}finally{busy=false}
 }
 const rate=/^\/v1\/hasibat\/(fx|gold|fuel)$/.exec(req.url||'');
 if(rate&&req.method==='GET'){
  if(!authenticated(req))return reply(res,403,{error:'unauthorized'});
  const observe=(feed,stage,sourceTime)=>console.info(JSON.stringify({job:'hasibat-card',kind:rate[1],feed,stage,sourceTime}));
  observe(rate[1],'request_received',null);
  try{
   const a=await runPrice(rate[1],{observe,cancelled:()=>res.destroyed});
   if(res.destroyed)return;
   if(!a)return reply(res,503,{error:'canonical_source_not_publishable'});
   observe(rate[1],'image_verified',a.asOf);
   res.writeHead(200,{'Content-Type':'image/png','Content-Length':a.bytes.length,'X-Card-SHA256':a.sha256,...(a.engine?{'X-Card-Engine':a.engine}:{}),'X-Midan-Card-Policy':'prices-only-v1','X-Source-As-Of':a.asOf,'X-Valid-Until':a.validUntil,'X-Card-Caption-B64':Buffer.from(a.caption,'utf8').toString('base64'),'Cache-Control':'no-store'});
   return res.end(a.bytes);
  }catch{if(!res.destroyed)return reply(res,503,{error:'original_rate_card_unavailable'});}
 }
 if(req.method!=='POST'||req.url!=='/v1/render')return reply(res,404,{error:'not_found'});
 const recoveryKey=String(req.headers['x-midan-independent']||'');
 const recoveryAuthorized=/^[a-f0-9]{64}$/.test(recoveryKey)&&timingSafeEqual(Buffer.from(sha(Buffer.from(recoveryKey)),'hex'),Buffer.from('344360038b466a6b39d89798a971db7699e207500d3419df5e17d05e36d1e53d','hex'));
 if(!authenticated(req)&&!recoveryAuthorized)return reply(res,403,{error:'unauthorized'});
 if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return reply(res,415,{error:'content_type'});
 if(!ready)return reply(res,503,{error:'renderer_initializing'});
 if(busy||busyRates){res.setHeader('Retry-After','3');return reply(res,503,{error:'renderer_busy'});}
 const studio=req.headers['x-midan-studio']||'';
 if(studio&&(!authenticated(req)||!['alkhabour','euphrats-post','nahermedia'].includes(studio)))return reply(res,400,{error:'invalid_studio'});
 busy=true;try{const {jpg,hash}=await render(await read(req),studio);res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':jpg.length,'X-Card-SHA256':hash,'X-Card-Engine':studio?'midan-dispatch-v1':'skia-cpu','Cache-Control':'no-store'});res.end(jpg);}
 catch(e){const m=String(e?.message||'');reply(res,503,{error:/^[a-z0-9_]{1,70}$/.test(m)?m:'render_failed'});}finally{busy=false;}
});
async function startupTest(){
 const bytes=await sharp({create:{width:800,height:450,channels:3,background:'#A5B6C7'}}).webp().toBuffer();
 const photo={base64:bytes.toString('base64'),sha256:sha(bytes)};
 const base={title:'اختبار داخلي لتوليد بطاقات ميدان الخبر',fullText:'فحص تقني لسلامة عرض العناوين العربية والصور الأصلية من دون تشغيل المتصفح.',source:'سانا',date:'2026-11-28T21:00:00Z',sourceUrl:'https://sana.sy/',total:2};
 for(const position of [0,1]){
  const r=await render({item:{...base,position},photo});
  if(r.hash!==sha(r.jpg))throw Error('startup_hash');
 }
 try{const a=await renderFieldPng({title:'اختبار داخلي لسلامة عرض العناوين العربية'});if(a.sha256!==sha(a.bytes)||a.width!==1080||a.height!==900)throw Error('field_startup');fieldReady=true;console.info(JSON.stringify({event:'field_native_startup_verified',width:a.width,height:a.height}));}catch(e){console.warn(JSON.stringify({event:'field_native_startup_failed',reason:String(e.message).slice(0,80)}))}
 ready=true;
 console.log(JSON.stringify({event:'startup_verified',engine:'skia-cpu',main:true,documentary:true,actualBrandAssets:true}));
}
server.requestTimeout=30000;server.headersTimeout=10000;server.listen(PORT,'0.0.0.0');
startupTest().then(()=>{void warmOriginalFx().then(()=>console.info(JSON.stringify({event:'fx_browser_assets_warmed'}))).catch(e=>console.info(JSON.stringify({event:'fx_browser_warm_failed',errorType:e?.name||'Error'})));}).catch(e=>{console.error(JSON.stringify({event:'startup_failed',reason:String(e?.message||'error').slice(0,80)}));server.close(()=>process.exit(1));});
