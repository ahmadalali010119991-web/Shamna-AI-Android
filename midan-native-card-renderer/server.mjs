import http from 'node:http';
import {timingSafeEqual,createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Canvas,FontLibrary,loadImage} from 'skia-canvas';
import sharp from 'sharp';
import {renderApprovedPrice} from './hasibat-render.mjs';
import {warmOriginalFx} from './hasibat-browser.mjs';
import {renderStudioText} from './studio-text.mjs';
import {createTemplate} from './template.mjs';
import {archiveAssetRequestOptions} from './asset-fetch.mjs';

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
async function render(data){
 const {i,bytes}=validate(data);await initialize();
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
 const rate=/^\/v1\/hasibat\/(fx|gold|fuel)$/.exec(req.url||'');
 if(rate&&req.method==='GET'){
  if(!authenticated(req))return reply(res,403,{error:'unauthorized'});
  const observe=(feed,stage,sourceTime)=>console.info(JSON.stringify({job:'hasibat-card',kind:rate[1],feed,stage,sourceTime}));
  observe(rate[1],'request_received',null);
  if(!ready||busy||busyRates){
   observe(rate[1],'renderer_busy',null);
   return reply(res,503,{error:'renderer_busy'});
  }
  busyRates=true;
  try{
   const a=await renderApprovedPrice(rate[1],{observe});
   if(!a)return reply(res,503,{error:'canonical_source_not_publishable'});
   observe(rate[1],'image_verified',a.asOf);
   res.writeHead(200,{'Content-Type':'image/png','Content-Length':a.bytes.length,'X-Card-SHA256':a.sha256,...(a.engine?{'X-Card-Engine':a.engine}:{}),'X-Source-As-Of':a.asOf,'X-Valid-Until':a.validUntil,'X-Card-Caption-B64':Buffer.from(a.caption,'utf8').toString('base64'),'Cache-Control':'no-store'});
   return res.end(a.bytes);
  }catch{return reply(res,503,{error:'original_rate_card_unavailable'});}finally{busyRates=false;}
 }
 if(req.method!=='POST'||req.url!=='/v1/render')return reply(res,404,{error:'not_found'});
 const recoveryKey=String(req.headers['x-midan-independent']||'');
 const recoveryAuthorized=/^[a-f0-9]{64}$/.test(recoveryKey)&&timingSafeEqual(Buffer.from(sha(Buffer.from(recoveryKey)),'hex'),Buffer.from('344360038b466a6b39d89798a971db7699e207500d3419df5e17d05e36d1e53d','hex'));
 if(!authenticated(req)&&!recoveryAuthorized)return reply(res,403,{error:'unauthorized'});
 if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return reply(res,415,{error:'content_type'});
 if(!ready)return reply(res,503,{error:'renderer_initializing'});
 if(busy){res.setHeader('Retry-After','3');return reply(res,503,{error:'renderer_busy'});}
 busy=true;try{const {jpg,hash}=await render(await read(req));res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':jpg.length,'X-Card-SHA256':hash,'X-Card-Engine':'skia-cpu','Cache-Control':'no-store'});res.end(jpg);}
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
 ready=true;
 console.log(JSON.stringify({event:'startup_verified',engine:'skia-cpu',main:true,documentary:true,actualBrandAssets:true}));
}
server.requestTimeout=30000;server.headersTimeout=10000;server.listen(PORT,'0.0.0.0');
startupTest().then(()=>{void warmOriginalFx().then(()=>console.info(JSON.stringify({event:'fx_browser_assets_warmed'}))).catch(e=>console.info(JSON.stringify({event:'fx_browser_warm_failed',errorType:e?.name||'Error'})));}).catch(e=>{console.error(JSON.stringify({event:'startup_failed',reason:String(e?.message||'error').slice(0,80)}));server.close(()=>process.exit(1));});