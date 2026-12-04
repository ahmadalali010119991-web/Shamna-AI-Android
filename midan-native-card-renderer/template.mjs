export function omitNamedSource(item){
 try{const u=new URL(String(item?.sourceUrl||''));return u.protocol==='https:'&&u.hostname==='t.me'&&!u.username&&!u.password&&!u.port&&/^\/(?:s\/)?(?:Private_Source99|alkhabour|suhebb0|sohebb1993|d24net|euphrats_post|nahermedia|alekhbariahsy)\/[1-9]\d*\/?$/i.test(u.pathname)}catch{return false}
}
export function createTemplate(runtime){const document=runtime.document,FontFace=runtime.FontFace;return (()=>{"use strict";
const W=1080,H=1350, F='"Midan Plex Arabic"', C={navy:"#06142B",blue:"#0A2D60",gold:"#F0BC55",white:"#F4F7FC",muted:"#C7D8EC"};
const entities={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" ",ndash:"–",mdash:"—",hellip:"…"};
function clean(raw){let s=String(raw||"");for(let i=0;i<4;i++){const n=s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|ndash|mdash|hellip);/gi,(m,k)=>{if(k[0]!=="#")return entities[k.toLowerCase()]??m;const code=k[1].toLowerCase()==="x"?parseInt(k.slice(2),16):Number(k.slice(1));return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):m});if(n===s)break;s=n}return s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,"").replace(/[\s\u00a0]+/gu," ").trim()}
function norm(s){return clean(s).replace(/[ً-ْـ]/g,"").replace(/[أإآ]/g,"ا").replace(/[^\p{L}\p{N}]+/gu," ").trim()}
function brief(title,body){const t=norm(title);const paragraphs=String(body||"").split(/\r?\n+/).map(clean).filter(Boolean).map(s=>s.replace(/^(?:[^\n]{1,28}[-–—]\s*سانا|دمشق[-–—]سانا|سانا)\s*[:：–—-]?\s*/u,""));for(const p of paragraphs.slice(0,5)){const sentences=p.match(/[^.!؟؛]+(?:[.!؟؛]|$)/gu)||[p];for(let s of sentences){s=clean(s);const k=norm(s);if(k.length<30||k===t||t.includes(k)||/^(?:المصدر|تابعنا|اقرأ|إعلان تحريري|إعلان تجاري|الوسوم)/u.test(s))continue;if(s.length<=156)return s;const cut=s.slice(0,153).replace(/\s+\S*$/u,"").replace(/[،؛:–—-]+$/u,"");if(cut.length>=35)return cut+"…"}}return ""}
function image(url){return runtime.image(url)}
function font(g,size,weight){g.font=weight+" "+size+"px "+F;g.direction="rtl";g.textAlign="right";g.textBaseline="alphabetic"}
function rows(g,s,width){const lines=[];let line="";for(const word of clean(s).split(/\s+/u)){if(g.measureText(word).width>width)return null;const next=line?line+" "+word:word;if(line&&g.measureText(next).width>width){lines.push(line);line=word}else line=next}if(line)lines.push(line);return lines}
function fit(g,s,w,h,max,min,weight,maxLines){for(let sz=max;sz>=min;sz--){font(g,sz,weight);const lines=rows(g,s,w),lh=Math.ceil(sz*1.32);if(lines&&lines.length<=maxLines&&lines.length*lh<=h)return{font:sz,lines,lh}}return null}
function paint(g,layout,box,weight,color){font(g,layout.font,weight);g.fillStyle=color;let y=box.y+(box.h-layout.lines.length*layout.lh)/2+layout.font;for(const line of layout.lines){g.fillText(line,box.x+box.w,y);y+=layout.lh}}
function contain(g,img,x,y,w,h){const r=Math.min(w/img.naturalWidth,h/img.naturalHeight);const dw=img.naturalWidth*r,dh=img.naturalHeight*r;g.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh)}

function documentary(item,photo,brand,logo){
 const c=document.createElement("canvas");c.width=W;c.height=H;const g=c.getContext("2d",{alpha:false});
 g.fillStyle=C.navy;g.fillRect(0,0,W,H);
 contain(g,brand,944,14,66,66);font(g,32,600);g.fillStyle=C.white;g.fillText("ميدان الخبر",922,58);
 g.direction="ltr";g.textAlign="left";g.fillStyle=C.gold;g.font="600 32px "+F;g.fillText((item.position+1)+" / "+item.total,42,58);
 g.fillRect(0,95,W,3);g.fillStyle="#0B2344";g.fillRect(0,98,W,1130);
 contain(g,photo,0,98,W,1130);
 g.fillStyle=C.gold;g.fillRect(0,1228,W,3);
 font(g,31,600);g.fillStyle=C.white;const source=omitNamedSource(item)?"":"المصدر: "+clean(item.source||"ميدان الخبر");let size=31;while(size>20&&g.measureText(source).width>630)font(g,--size,600);g.fillText(source,logo?965:1030,1290);if(logo)contain(g,logo,980,1252,50,50);
 g.direction="ltr";g.textAlign="left";g.font="600 29px "+F;g.fillStyle=C.gold;g.fillText("@maydan_alkhabar",42,1290);
 return{canvas:c,title:"",summary:"",layout:{photo:true,kind:"documentary",width:W,height:H,font:"IBM Plex Sans Arabic"}};
}

async function render(item){
 const title=clean(item.title),summary=brief(title,item.fullText||item.summary||"");if(!title||!item.photo)throw Error("missing_title_or_photo");
 const [regular,semibold]=await Promise.all([new FontFace("Midan Plex Arabic","url(/assets/midan-plex-regular.ttf)",{weight:"400"}).load(),new FontFace("Midan Plex Arabic","url(/assets/midan-plex-semibold.ttf)",{weight:"600"}).load()]);document.fonts.add(regular);document.fonts.add(semibold);
 const [photo,brand]=await Promise.all([image(item.photo),image("/assets/icon-192-v2.png")]);
 const logoUrl=omitNamedSource(item)?"":/سانا/.test(item.source)?"/source-logos/sana.png":/الجزيرة/.test(item.source)?"/source-logos/aljazeera.png":/صهيب/.test(item.source)?"/source-logos/suhaib.png":/بي بي سي/.test(item.source)?"/source-logos/bbc.png":"";
 const logo=logoUrl?await image(logoUrl).catch(()=>null):null;
 if(item.position>0)return documentary(item,photo,brand,logo);
 const c=document.createElement("canvas");c.width=W;c.height=H;const g=c.getContext("2d",{alpha:false});
 g.fillStyle=C.navy;g.fillRect(0,0,W,H);g.fillStyle=C.blue;g.fillRect(0,105,W,1094);
 contain(g,brand,932,17,72,72);font(g,36,600);g.fillStyle=C.white;g.fillText("ميدان الخبر",909,65);
 font(g,27,600);g.fillStyle=C.gold;g.textAlign="left";g.fillText(omitNamedSource(item)?(item.total>1?"1 / "+item.total:""):(item.total>1?"منشور من المصدر   •   1 / "+item.total:"منشور من المصدر"),46,64);
 g.fillStyle=C.gold;g.fillRect(0,104,W,3);
 const photoY=107,photoH=summary?548:655;g.fillStyle="#0B2344";g.fillRect(0,photoY,W,photoH);contain(g,photo,0,photoY,W,photoH);
 const start=photoY+photoH;g.fillStyle=C.gold;g.fillRect(0,start,W,3);g.fillStyle=C.blue;g.fillRect(0,start+3,W,1196-start-3);
 const tb={x:56,y:start+23,w:968,h:summary?280:1196-start-50};
 let tl=fit(g,title,tb.w,tb.h,68,34,600,5),summaryLayout=null;
 if(!tl)throw Error("title_does_not_fit");paint(g,tl,tb,600,C.white);
 if(summary){const sb={x:58,y:tb.y+tb.h+13,w:964,h:1196-(tb.y+tb.h+13)-15};summaryLayout=fit(g,summary,sb.w,sb.h,40,31,400,4);if(!summaryLayout)throw Error("summary_does_not_fit");g.fillStyle=C.gold;g.fillRect(977,sb.y+3,47,3);paint(g,summaryLayout,sb,400,C.muted)}
 g.fillStyle=C.navy;g.fillRect(0,1196,W,154);g.fillStyle=C.gold;g.fillRect(48,1196,984,2);
 const source=omitNamedSource(item)?"":"المصدر: "+clean(item.source||"ميدان الخبر");let size=29;font(g,size,600);while(size>19&&g.measureText(source).width>580)font(g,--size,600);g.fillStyle=C.white;g.fillText(source,logo?965:1024,1249);
 if(logo)contain(g,logo,980,1210,44,44);
 let date="";try{date=new Intl.DateTimeFormat("ar-SY",{timeZone:"Asia/Damascus",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(item.date))}catch{}font(g,23,400);g.textAlign="left";g.fillStyle=C.muted;g.fillText(date,48,1249);
 g.fillStyle="#0C325D";g.beginPath();g.roundRect(48,1270,984,61,12);g.fill();font(g,28,600);g.fillStyle=C.white;g.fillText("تيليجرام",1007,1310);g.textAlign="left";g.direction="ltr";g.fillStyle=C.gold;g.fillText("@maydan_alkhabar",75,1310);
 return{canvas:c,title,summary,layout:{photo:true,kind:"main",titleLayout:tl,summaryLayout,font:"IBM Plex Sans Arabic",width:W,height:H}};
}
return {render,clean,brief};
})();}
