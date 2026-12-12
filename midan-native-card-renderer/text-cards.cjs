const {createCanvas,loadImage}=require('@napi-rs/canvas'); 
const path=require('node:path');
const {GlobalFonts}=require('@napi-rs/canvas');
for(const [file,name] of [['NotoSansArabic-Bold.ttf','CardArabic'],['DejaVuSans-Bold.ttf','CardLatin']]){
 if(!GlobalFonts.registerFromPath(path.join(__dirname,file),name))throw Error('card_font');
}
const W=1254,H=1410,white='#f7fbff',gold='#ffda80';
function layout(g,text,max,width,height){
 if(text.length>1800)throw Error('overflow');
 for(let px=Math.min(max,Math.ceil(Math.sqrt(width*height/Math.max(1,text.length)*2)));px>=30;px-=2){
  if(text.length*px*px*.35>width*height)continue;
  const font='bold '+px+'px "CardArabic","CardLatin"';g.font=font;
  let rows=[],step=Math.ceil(px*1.51);
  for(let p of text.split('\n')){
   if(!p){rows.push('');continue}
   const tokens=p.match(/\S+\s*|\s+/gu)||[],dp=Array(tokens.length+1).fill(Infinity),next=[];
   dp[tokens.length]=0;
   for(let i=tokens.length-1;i>=0;i--){
    let line='';
    for(let j=i;j<tokens.length;j++){
     line+=tokens[j];let w=g.measureText(line.trim()).width;if(w>width)break;
     let cost=(width-w)**2+dp[j+1]+(/(?:^| )(?:من|في|على|إلى|عبد|عبد القادر|مطار|مروان|اللواء|العميد)$/.test(line.trim())?width**2:0);if(cost<dp[i]){dp[i]=cost;next[i]=j+1}
    }
   }
   if(!isFinite(dp[0])){rows=null;break}
   for(let i=0;i<tokens.length;i=next[i])rows.push(tokens.slice(i,next[i]).join(''));
  }
  if(!rows)continue;
  let h=rows.reduce((s,l)=>s+step*(l?1:.48),0);
  if(h<=height&&rows.join('')===text.replaceAll('\n',''))return {rows,font,step,h};
 }
 throw Error('overflow');
}
async function card({title,body},type){
 const c=createCanvas(W,H),g=c.getContext('2d'),brand=await loadImage(path.join(__dirname,'frame.webp')),quote=type==='Statement',urgent=type==='Urgent';
 const grad=g.createRadialGradient(640,590,15,630,700,840);grad.addColorStop(0,'#10325a');grad.addColorStop(.7,'#061d38');grad.addColorStop(1,'#020f23');g.fillStyle=grad;g.fillRect(0,0,W,H);
 g.drawImage(brand,0,0,W,183,0,0,W,183);g.drawImage(brand,0,1114,W,140,0,H-140,W,140);
 function rule(x,y,w,h=2,col=gold){let f=g.createLinearGradient(x,0,x+w,0);f.addColorStop(0,col+'00');f.addColorStop(.5,col);f.addColorStop(1,col+'00');g.fillStyle=f;g.fillRect(x,y,w,h)}
 function poly(arr,col){g.fillStyle=col;g.beginPath();for(let i=0;i<arr.length;i+=2)g.lineTo(arr[i],arr[i+1]);g.closePath();g.fill()}
 g.direction='rtl';g.textBaseline='middle';g.textAlign='center';
 if(type!=='News'){
 const badge=g.createLinearGradient(0,86,0,165);badge.addColorStop(0,urgent?'#fc424b':'#ffe28c');badge.addColorStop(1,urgent?'#a20519':'#d39223');
 poly([174,86,416,86,372,164,129,164],badge);
 g.fillStyle=urgent?white:'#03142b';g.font='bold 49px "CardArabic"';g.fillText(urgent?'عاجل':'تصريح',270,119);
 }
 const frame=g.createLinearGradient(25,210,1215,1250);['#9e6b21','#ffdd88','#aa7c2d','#ffdc72','#966422'].forEach((v,i)=>frame.addColorStop(i/4,v));
 g.strokeStyle=frame;g.lineWidth=3;g.beginPath();g.roundRect(38,217,W-76,1015,32);g.stroke();
 rule(211,215,820,5);rule(310,1230,630,4);
 g.save();g.globalAlpha=.085;g.strokeStyle='#65b9e3';g.lineWidth=1.5;
 for(let k=0;k<8;k++){g.beginPath();g.ellipse(640,1550,880+k*32,455+k*23,-.22,0,Math.PI*2);g.stroke()}
 g.restore();
 const accent=urgent?'#ff414d':gold;
 function draw(a,y,color,align='center'){
 g.font=a.font;g.textAlign=align;g.fillStyle=color;g.shadowColor='#00112e';g.shadowBlur=5;
 for(let l of a.rows){if(l)g.fillText(l.trim(),align==='right'?1138:627,y+.425*a.step);y+=a.step*(l?1:.48)}
 g.shadowBlur=0;return y;
 }
 function divider(y){rule(252,y,750,2,accent);poly([617,y,627,y-10,637,y,627,y+10],accent)}
 if(quote){
  const b=layout(g,body,51,1012,684),t=layout(g,title,44,1022,147);
  g.font='bold 144px CardLatin';g.fillStyle=gold;g.fillText('“',1085,303);rule(115,302,825,2);
  const y=draw(b,360+(682-b.h)/2,white,'right');rule(102,1060,1050,2);draw(t,1146-t.h/2,gold);
 }else if(urgent){
  let a=layout(g,body.startsWith(title)?body:title+'\n'+body,85,1004,780);
  const top=720-a.h/2;rule(206,top-49,842,3,accent);rule(206,top+a.h+49,842,3,accent);
  draw(a,top,white);
 }else{
  const suffix=body.startsWith(title)?body.slice(title.length):body;
  const mark=suffix.match(/^[،.:؛]+/u)?.[0]||'';
  const rest=suffix.slice(mark.length);
  if(!rest.trim()){
   const a=layout(g,body,80,1010,819);
   draw(a,725-a.h/2,gold);divider(727+a.h/2+42);
   return c.encode('png');
  }
  let a=layout(g,title+mark,69,1005,437),b=layout(g,rest,55,1005,884-a.h);
  let y=draw(a,724-(a.h+b.h+113)/2,gold);divider(y+50);draw(b,y+113,white);
 }
 return c.encode('png');
}
function kind({title,body,priority}){
 if(['urgent','critical'].includes(priority)||[title,body].some(t=>/^\s*#?عاجل(?:\s|[|:،-]|$)/u.test(t)))return 'Urgent';
 if(body&&body!==title&&!body.startsWith(title)&&title.length<=96&&
  /^(?:تصريح(?:ات)?\s|المتحدث باسم |الناطق باسم |قائد |وزير |رئيس |مدير |محافظ |وزارة |محافظة |إدارة )/u.test(title)&&
  !/ (?:يعلن|تعلن|يؤكد|تؤكد|يلتقي|يجري|تجري|يصدر|تصدر|يدعو|تدعو|يبحث|تبحث|يتفقد|تفتتح|يفتتح|خلال|في زيارة) |[،.؟!]/u.test(title)&&
  (/[：:]$|^(?:تصريح|المتحدث باسم |الناطق باسم )| (?:العميد|اللواء|العقيد|الدكتور|المهندس) /u.test(title)||/^(وزارة|إدارة) [^ ]+( [^ ]+){0,3}$/u.test(title)))return 'Statement';
 return 'News';
}
module.exports={card,kind};
