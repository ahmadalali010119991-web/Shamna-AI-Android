// Adaptation of Studio index.html, Git blob de459279a8a9665b3f5943bfe0c86fa952099352. Original Canvas drawing and text fitting functions preserved.
// Cairo font is pinned to the same revision and Git blob as catalog/embed_fonts.py.
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Canvas,FontLibrary} from 'skia-canvas';
import sharp from 'sharp';
const FONT_URL='https://raw.githubusercontent.com/google/fonts/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl/cairo/Cairo%5Bslnt%2Cwght%5D.ttf';
const FONT_SHA='25641b1c828857698457bcd9f5a102616b4e8033';
let fontReady;
export async function initializeStudioFont(){
 if(!fontReady)fontReady=(async()=>{
  const r=await fetch(FONT_URL,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok||!r.body)throw Error('studio_font_http');
  const chunks=[];let n=0;const rd=r.body.getReader();try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>2000000){await rd.cancel();throw Error('studio_font_size')}chunks.push(x.value)}}finally{rd.releaseLock()}
  const bytes=Buffer.concat(chunks),sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  if(sha!==FONT_SHA)throw Error('studio_font_integrity');
  const dir=path.join(tmpdir(),'midan-studio-font');await mkdir(dir,{recursive:true,mode:0o700});const file=path.join(dir,'Cairo.ttf');await writeFile(file,bytes,{mode:0o600});
  FontLibrary.use('Midan Cairo',[file]);if(!FontLibrary.has('Midan Cairo'))throw Error('studio_font_registration');
  return true;
 })().catch(e=>{fontReady=null;throw e});
 return fontReady;
}
export async function renderStudioText(input){
 if(!input||typeof input.text!=='string'||input.text.length>5000||!input.text.trim()||typeof input.priority!=='string'||Object.keys(input).some(x=>!['text','priority'].includes(x)))throw Error('studio_input');
 await initializeStudioFont();
 const W=1600,H=2000,pw=1200,ph=1500,C=new Canvas(pw,ph);C.gpu=false;
 const g=C.getContext('2d');g.setTransform(pw/W,0,0,pw/W,0,0);
 const controls={source:'',news:input.text, specialSize:'70',sourceSize:'43',textWeight:'700',lineSpace:'135',specialAlign:'right',fitMode:'auto'};
 const $=id=>({value:controls[id]||''}),fontChoices={Cairo:'Midan Cairo'};
 const fontChoice=()=>fontChoices.Cairo,requested=id=>Number($(id).value),exactSize=()=>false,bodyWeight=()=>700,leading=()=>1.35,sizeMin=(max,floor)=>Math.min(Math.floor(max),floor),typographyKey=()=>JSON.stringify(controls);
function font(size,weight=700){g.font=(weight>=600?(fontChoice()===fontChoices.Cairo?800:700):400)+" "+size+"px \""+fontChoice()+"\",Tahoma,Arial,sans-serif";}function path(x,y,w,h,r){g.beginPath();g.roundRect(x,y,w,h,r);}function grad(x,y,w,h,stops){const a=g.createLinearGradient(x,y,x+w,y+h);stops.forEach(([p,c])=>a.addColorStop(p,c));return a;}function gold(x,y,w,h){return grad(x,y,w,h,[[0,'#96713e'],[.25,'#d7b779'],[.53,'#b18c52'],[.77,'#e5c688'],[1,'#a17a43']]);}function text(t,x,y,size,color='#f5f7fb',weight=700,align='right',dir='rtl'){g.save();font(size,weight);g.fillStyle=color;g.textAlign=align;g.direction=dir;g.textBaseline='middle';g.fillText(t,x,y);g.restore();}
function slash(x,y){g.save();g.fillStyle=gold(x,y,100,75);for(let i=0;i<3;i++){g.beginPath();g.moveTo(x+i*29+23,y);g.lineTo(x+i*29+39,y);g.lineTo(x+i*29+7,y+62);g.lineTo(x+i*29-9,y+62);g.closePath();g.fill();}g.restore();}
function glow(x,y,w){g.save();let a=g.createRadialGradient(x,y,0,x,y,w);a.addColorStop(0,'#ffe6a9c0');a.addColorStop(.15,'#edb55455');a.addColorStop(1,'#d7a24600');g.translate(x,y);g.scale(1,.055);g.translate(-x,-y);g.fillStyle=a;g.fillRect(x-w,y-w,w*2,w*2);g.restore();}
function footer(){g.fillStyle=grad(0,1058,W,142,[[0,'#122235'],[.5,'#0e1e2d'],[1,'#152438']]);g.fillRect(0,1058,W,142);g.fillStyle=gold(0,1058,W,0);g.fillRect(0,1058,W,4);glow(800,1060,240);g.save();g.translate(54,1110);g.scale(.66,.66);slash(0,0);g.restore();g.save();g.translate(1490,1110);g.scale(.66,.66);slash(0,0);g.restore();
function circle(x,c){g.fillStyle=c;g.beginPath();g.arc(x,1129,25,0,Math.PI*2);g.fill();}circle(154,'#279fcf');g.save();g.translate(154,1129);g.scale(.60,.60);g.translate(-256,-1128);g.fillStyle='#fff';g.beginPath();g.moveTo(225,1124);g.lineTo(285,1102);g.lineTo(273,1151);g.lineTo(255,1134);g.lineTo(246,1143);g.lineTo(246,1129);g.closePath();g.fill();g.restore();circle(592,'#1877f2');g.save();g.fillStyle='#fff';g.font='bold 43px Arial';g.textAlign='center';g.textBaseline='middle';g.fillText('f',592,1131);g.restore();
g.save();g.direction='ltr';g.font='34px Arial,sans-serif';g.textAlign='left';g.textBaseline='middle';g.fillStyle='#f8fbff';g.fillText('@maydan_alkhabar',190,1129);g.font='31px Arial,sans-serif';g.fillText('@maydan.alkhabar',628,1129);g.restore();g.fillStyle='#a88b58';g.fillRect(548,1105,2,48);g.fillRect(984,1094,3,69);text('ميدان الخبر',1450,1129,58,gold(1030,1095,420,65),800);}
function bg(){g.fillStyle=grad(0,0,W,H,[[0,'#0a192a'],[.4,'#14283d'],[1,'#101d2e']]);g.fillRect(0,0,W,H);g.save();g.strokeStyle='#3c719b38';g.lineWidth=2;for(let i=0;i<8;i++){g.beginPath();g.ellipse(315,120,350+i*47,180+i*25,-.25,0,Math.PI*2);g.stroke();}for(let y=36;y<300;y+=17)for(let x=45;x<825;x+=17){let a=(x-370)/405,b=(y-125)/185;if(a*a+b*b<1&&Math.sin(x*.018+y*.012)+Math.sin(y*.046-x*.008)>.02){g.fillStyle=`rgba(53,125,179,${.12+(1-a*a-b*b)*.23})`;g.beginPath();g.arc(x,y,3.8,0,Math.PI*2);g.fill();}}for(let i=0;i<5;i++){g.beginPath();g.moveTo(-50,825+i*35);g.bezierCurveTo(420,1090+i*14,1150,1090-i*19,1650,810+i*28);g.strokeStyle=i===3?'#d4a5578a':'#28628d50';g.lineWidth=i===3?3:2;g.stroke();}g.restore();}
function badge(kind){const colors={'عاجل':['#e22a31','#a70812','#69060b'],'مناشدة':['#ca7426','#985017','#673209'],'تنويه':['#246ea7','#164778','#0d2f53'],'تنبيه':['#e9b955','#bc8529','#835610'],'تحذير':['#c44320','#942a18','#65180e']}[kind];if(!colors)return;g.save();g.beginPath();g.moveTo(1150,53);g.lineTo(1540,53);g.lineTo(1496,177);g.lineTo(1106,177);g.closePath();g.fillStyle=grad(0,53,0,124,[[0,colors[0]],[.45,colors[1]],[1,colors[2]]]);g.fill();g.lineWidth=4;g.strokeStyle=gold(1106,53,430,124);g.stroke();glow(1385,53,135);text('#'+kind,1324,112,62,kind==='تنبيه'?'#102030':'#fff',800,'center');g.restore();}
function wrap(s,size,width,weight=bodyWeight()){font(size,weight);const result=[];for(const p of s.split('\n')){if(!p.trim()){result.push('');continue;}let row='';for(const word of p.trim().split(/\s+/)){const cand=row?row+' '+word:word;if(g.measureText(cand).width<=width){row=cand;continue;}if(row){result.push(row);row='';}if(g.measureText(word).width>width)return null;row=word;}if(row)result.push(row);}return result;}
function splitText(){let source=$('source').value.trim().replace(/[:：]+$/,'').trim(),body=$('news').value.trim();if(!source){const m=body.match(/^([^:\n：]{3,110})[:：]\s*([\s\S]+)$/);if(m&&!/https?$/i.test(m[1])){source=m[1].trim();body=m[2].trim();}}return{source,body};}
const fitCache=new Map();function fit(source,body,space,hasPhoto){if(body.length>5000||source.length>250)return null;const k=JSON.stringify([source,body,space,hasPhoto,typographyKey()]);if(fitCache.has(k))return fitCache.get(k);const v=fitRaw(source,body,space,hasPhoto);if(fitCache.size>=24)fitCache.clear();fitCache.set(k,v);return v;}function fitRaw(source,body,space,hasPhoto){const max=requested('specialSize'),ssMax=requested('sourceSize');for(let size=max;size>=sizeMin(max,36);size--){const ss=exactSize()?ssMax:Math.min(ssMax,Math.max(28,size));const sl=source?wrap(source+':',ss,1390,700):[],bl=wrap(body,size,1390,bodyWeight());if(!sl||!bl)continue;let sh=ss*leading(),bh=size*leading(),total=sl.length*sh+bl.length*bh+(sl.length?14:0);if(total<=space)return{size,ss,sl,bl,sh,bh,total};}return null;}

 const {source,body}=splitText();if(!body.trim())throw Error('studio_empty');
 const kind=['urgent','critical','عاجل'].includes(input.priority.toLowerCase())?'عاجل':'';
 bg();let floor=H-142,top=kind?210:110,bottom=floor-38;
 const layout=fit(source,body,bottom-top-82,false);if(!layout)throw Error('studio_text_overflow');
 const panelH=Math.min(bottom-top,Math.max(240,layout.total+100)),mid=(top+bottom)/2;top=Math.round(mid-panelH/2);bottom=top+panelH;
 path(47,top,1506,bottom-top,36);g.fillStyle=grad(47,top,1506,bottom-top,[[0,'#142437'],[1,'#101f30']]);g.fill();g.lineWidth=3.4;g.strokeStyle=gold(47,top,1506,bottom-top);g.stroke();glow(470,top,240);glow(1150,bottom,270);
 let y=top+(bottom-top-layout.total)/2;for(const line of layout.sl){text(line,1493,y+layout.sh/2,layout.ss,'#c8a05e',700,'right');y+=layout.sh}if(layout.sl.length)y+=15;
 for(const line of layout.bl){text(line,1493,y+layout.bh/2,layout.size,'#f7f9fc',bodyWeight(),'right');y+=layout.bh}
 if(kind)badge(kind);g.save();g.translate(0,H-1200);footer();g.restore();
 const bytes=await C.toBuffer('png'),m=await sharp(bytes).metadata();if(m.format!=='png'||m.width!==pw||m.height!==ph||bytes.length<1000||bytes.length>4194304)throw Error('studio_output_integrity');
 return {bytes,width:pw,height:ph,sha256:createHash('sha256').update(bytes).digest('hex'),fontPx:layout.size*pw/W};
}
