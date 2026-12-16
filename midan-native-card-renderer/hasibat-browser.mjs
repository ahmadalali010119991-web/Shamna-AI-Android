import {createHash} from 'node:crypto';
import {chromium} from 'playwright-core';
import binary from '@sparticuz/chromium';
import sharp from 'sharp';
const ORIGIN='https://hasibat-app-assets.local';
const RAW='https://raw.githubusercontent.com/ahmadalali010119991-web/Shamna-AI-Android/be532e7e03e4ec1453a201a7d645acb6084dc993/hasibat-original-renderer/';
const paths={
 'index.html':['e03167cf74546286979110ee0ca05bac2189a82c836b40095b058a3c898c7947','text/html',98697],
 'share-results.js':['d0a96137f9ee366d88c9cb53cf5657baefc9b3e35f18888002f1246195c2bb37','text/javascript',102415],
 'share-prices.js':['efc99609e4e0488918e52211c775a6364c7565f96c4dcb404567640b92c7e867','text/javascript',10790],
 'fuel-widget.js':['250a8397b98bdb90343db9a54577087f5cfe2e3a18388d3316751867edf8b4f4','text/javascript',6464],
 'world-currencies.js':['5d3e4edf9868237c87ef4874ccc2c6dc177565a8541ad024e48b1eecbf466392','text/javascript',14311],
 'fuel-widget.css':['8c171785051c48290d8393241731b032f7e4defbe3ceee0367c507f750cff359','text/css',1821],
 'world-currencies.css':['42b387818406f741dbf042374d2a9d8d276de333e66c1edb3107c81a28355fa9','text/css',2774],
 'app_logo.png':['c5f90a8348ccaa3dbf3b30449c480aa832661edeeffb58c4c4401cdf8f96a259','image/png',51467],
 'awareness-53.json':['3e7f34f0f43bef32c3946fc2561f6cfa8f133d1c68abbe17eb7d5914a74377dd','application/json',15217]
};
const key='hasibat:image-awareness:0cab30d6538203bef04a';
const hash=b=>createHash('sha256').update(b).digest('hex');
let pending;
async function assets(){
 if(!pending)pending=Promise.all(Object.entries(paths).map(async([name,[sha,type,len]])=>{
  const r=await fetch(RAW+name,{redirect:'error',signal:AbortSignal.timeout(7500)});
  if(!r.ok||!r.body)throw Error('hasibat_app_assets_unavailable');
  const chunks=[];let size=0;
  for await(const chunk of r.body){size+=chunk.length;if(size>len)throw Error('hasibat_app_assets_size');chunks.push(chunk)}
  const body=Buffer.concat(chunks);
  if(body.length!==len||hash(body)!==sha)throw Error('hasibat_app_assets_hash');
  return [name,{body,contentType:type}];
 })).then(Object.fromEntries).catch(e=>{pending=null;throw e;});
 return pending;
}
export async function assertCleanFxPng(bytes){
 const {data,info:{width,height,channels}}=await sharp(bytes,{limitInputPixels:3_500_000}).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
 if(width!==1080||height<1400||height>2600||channels!==3)throw Error('invalid-original-card');
 let heavy=0;
 for(let x=45;x<1035;x++){
  let run=0,peak=0;
  for(let y=100;y<Math.min(1500,height-50);y++){
   const j=(y*width+x)*3;
   run=(data[j]>150&&data[j+1]>150&&data[j+2]>90)?run+1:0;peak=Math.max(run,peak);
  }
  if(peak>=110)heavy++;
 }
 if(heavy>80)throw Error('invalid-original-card');
}
let execPromise;
function browserPath(){
 if(!execPromise)execPromise=binary.executablePath().catch(e=>{execPromise=null;throw e;});
 return execPromise;
}
export async function warmOriginalFx(){await Promise.all([assets(),browserPath()]);}
export async function renderOriginalFx({rates,tipIndex}){
 if(!Number.isInteger(tipIndex)||tipIndex<0||tipIndex>=53)throw Error('hasibat_tip_index');
 const order=Array.from({length:53},(_,i)=>(i+tipIndex)%53);
 const [files,executablePath]=await Promise.all([assets(),browserPath()]);
 const browser=await chromium.launch({executablePath,headless:true,timeout:6500,args:[...binary.args,'--disable-gpu']});
 try{
  const c=await browser.newContext({timezoneId:'Asia/Damascus',locale:'ar-SY',viewport:{width:1080,height:1800},serviceWorkers:'block'});
  await c.addInitScript(({key,order})=>localStorage.setItem(key,JSON.stringify({order,index:0,last:-1})),{key,order});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url()),name=u.pathname.slice(1)||'index.html';
   if(u.origin!==ORIGIN||u.search||!Object.hasOwn(files,name)||r.request().method()!=='GET')return r.abort();
   return r.fulfill({status:200,...files[name]});
  });
  const p=await c.newPage();p.setDefaultTimeout(4500);
  await p.goto(ORIGIN+'/index.html',{waitUntil:'load'});
  await p.evaluate(async x=>{
    await document.fonts.ready;
    window.onAppRates(x);
    const a=document.getElementById('amountInput'),s=document.getElementById('currencySelect');
    a.value='1';s.value='usd';a.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));
  },rates);
  await p.locator('#shareResults').click();
  const img=p.locator('#shareResultsPreview img');
  await img.waitFor({state:'attached'});
  const src=await img.getAttribute('src');
  if(!src?.startsWith('data:image/png;base64,')||src.length>2_000_100)throw Error('invalid-original-card');
  const bytes=Buffer.from(src.slice('data:image/png;base64,'.length),'base64');
  await assertCleanFxPng(bytes);
  return bytes;
 }finally{await browser.close();}
}
