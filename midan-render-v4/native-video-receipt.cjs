'use strict';
const crypto=require('node:crypto');
const channel='maydan_alkhabar',peerId='4321446340',origin='https://midan-archive.midan-khabar.workers.dev/open.html?article=';
const sha=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
const normalize=s=>s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/gu,' ').trim();
function validate(v,now=Date.now()){
 const keys=['after','articleId','captionSha256','videoBytes','observedAt',...(v&&Object.hasOwn(v,'videoSha256')?['videoSha256']:[])];
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==keys.sort().join(',')
 ||!Number.isSafeInteger(v.after)||v.after<1600||v.after+48>=1e8
 ||!/^[A-Za-z0-9_-]{1,120}$/.test(v.articleId||'')||!/^[a-f0-9]{64}$/.test(v.captionSha256||'')
 ||(Object.hasOwn(v,'videoSha256')&&!/^[a-f0-9]{64}$/.test(v.videoSha256||''))||!Number.isSafeInteger(v.videoBytes)||v.videoBytes<64||v.videoBytes>209715200
 ||!Number.isSafeInteger(v.observedAt)||v.observedAt<now-10800000||v.observedAt>now+60000)throw Error('invalid_ref');
 return v;
}
function observe(message,request,{allowUnlabelled=false}={}){
 const m=message,d=m?.media?.document;
 if(!m||String(m.peerId?.channelId||'')!==peerId||!Number.isSafeInteger(m.id)||m.id<=request.after||m.id>request.after+48||m.groupedId||
    typeof m.message!=='string'||m.message.length>30000||sha(normalize(m.message))!==request.captionSha256)return null;
 if(!d||Number(d.size?.toString())!==request.videoBytes||!/^video\//i.test(d.mimeType||'')||!d.attributes?.some(a=>a.className==='DocumentAttributeVideo'))return null;
 const created=m.date instanceof Date?Math.floor(m.date.getTime()/1000):m.date;
 if(!Number.isSafeInteger(created)||created*1000<request.observedAt-30000||created*1000>request.observedAt+600000)return null;
 const link=m.replyMarkup?.rows?.flatMap(r=>r.buttons||[]).filter(b=>String(b.url||'').startsWith(origin)).map(x=>x.url)||[];
 if(link.length ? new Set(link).size!==1||link[0]!==origin+request.articleId : !allowUnlabelled)return null;
 return {messageId:m.id,date:created,articleId:request.articleId,peerId,videoBytes:request.videoBytes,captionSha256:request.captionSha256};
}
async function findVideoReceipt(client,raw,clock=Date.now){
 const req=validate(raw,clock());
 const entity=await client.getEntity(channel);
 if(String(entity?.id||'')!==peerId||entity?.className!=='Channel')throw Error('wrong_peer');
 const m=await client.getMessages(entity,{ids:Array.from({length:48},(_,n)=>req.after+n+1)});
 if(!Array.isArray(m)||m.length>48)throw Error('invalid_response');
 const hits=m.map(x=>observe(x,req)).filter(Boolean);
 const stats={returned:0,inWindow:0,matchingLink:0,matchingContent:0,matchingSize:0,freshVideos:0};
 for(const x of m){
  if(!x||String(x.peerId?.channelId??'')!==peerId||!Number.isSafeInteger(x.id))continue;
  stats.returned++;
  const date=x.date instanceof Date?Math.floor(x.date.getTime()/1000):x.date;
  if(!Number.isSafeInteger(date)||date*1000<req.observedAt-30000||date*1000>req.observedAt+600000)continue;
  stats.inWindow++;
  const d=x.media?.document,v=d?.attributes?.some(y=>y.className==='DocumentAttributeVideo');
  if(!v)continue;
  stats.freshVideos++;
  if(typeof x.message==='string'&&x.message.length<=30000&&sha(normalize(x.message))===req.captionSha256)stats.matchingContent++;
  if(Number(d.size?.toString())===req.videoBytes)stats.matchingSize++;
  if(x.replyMarkup?.rows?.some(row=>row.buttons?.some(b=>b.url===origin+req.articleId)))stats.matchingLink++;
 }
 if(hits.length===1)return {state:'matched',receipt:hits[0]};
 if(hits.length>1)return {state:'ambiguous',stats};
 if(req.videoSha256&&req.videoBytes<=19000000){
  const candidates=m.map(x=>({message:x,receipt:observe(x,req,{allowUnlabelled:true})})).filter(x=>x.receipt);
  if(candidates.length>1)return {state:'ambiguous',stats};
  if(candidates.length===1){
   const {message,receipt}=candidates[0], hash=crypto.createHash('sha256');let received=0;
   for await(const bytes of client.iterDownload(message)){
    if(!(bytes instanceof Uint8Array)||bytes.length===0||received+bytes.length>req.videoBytes)return {state:'byte_mismatch',stats};
    received+=bytes.length;hash.update(bytes);
   }
   if(received===req.videoBytes&&hash.digest('hex')===req.videoSha256)return {state:'matched',receipt:{...receipt,videoSha256:req.videoSha256}};
   return {state:'byte_mismatch',stats};
  }
 }
 return {state:'not_observed',stats};
}
module.exports={validate,observe,findVideoReceipt};
