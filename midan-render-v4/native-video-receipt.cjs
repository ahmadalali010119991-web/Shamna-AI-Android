'use strict';
const crypto=require('node:crypto');
const channel='maydan_alkhabar',peerId='4321446340',origin='https://midan-archive.midan-khabar.workers.dev/open.html?article=';
const sha=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
const normalize=s=>s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/\s+/gu,' ').trim();
function validate(v,now=Date.now()){
 const keys=['after','articleId','captionSha256','videoBytes','observedAt'];
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==keys.sort().join(',')
 ||!Number.isSafeInteger(v.after)||v.after<1600||v.after+48>=1e8
 ||!/^[A-Za-z0-9_-]{1,120}$/.test(v.articleId||'')||!/^[a-f0-9]{64}$/.test(v.captionSha256||'')
 ||!Number.isSafeInteger(v.videoBytes)||v.videoBytes<64||v.videoBytes>209715200
 ||!Number.isSafeInteger(v.observedAt)||v.observedAt<now-10800000||v.observedAt>now+60000)throw Error('invalid_ref');
 return v;
}
function observe(message,request){
 const m=message,d=m?.media?.document;
 if(!m||String(m.peerId?.channelId||'')!==peerId||!Number.isSafeInteger(m.id)||m.id<=request.after||m.id>request.after+48||m.groupedId||
    typeof m.message!=='string'||m.message.length>30000||sha(normalize(m.message))!==request.captionSha256)return null;
 if(!d||Number(d.size?.toString())!==request.videoBytes||!/^video\//i.test(d.mimeType||'')||!d.attributes?.some(a=>a.className==='DocumentAttributeVideo'))return null;
 const created=m.date instanceof Date?Math.floor(m.date.getTime()/1000):m.date;
 if(!Number.isSafeInteger(created)||created*1000<request.observedAt-30000||created*1000>request.observedAt+600000)return null;
 const link=m.replyMarkup?.rows?.flatMap(r=>r.buttons||[]).filter(b=>String(b.url||'').startsWith(origin)).map(x=>x.url);
 if(!link||new Set(link).size!==1||link[0]!==origin+request.articleId)return null;
 return {messageId:m.id,date:created,articleId:request.articleId,peerId,videoBytes:request.videoBytes,captionSha256:request.captionSha256};
}
async function findVideoReceipt(client,raw,clock=Date.now){
 const req=validate(raw,clock());
 const entity=await client.getEntity(channel);
 if(String(entity?.id||'')!==peerId||entity?.className!=='Channel')throw Error('wrong_peer');
 const m=await client.getMessages(entity,{ids:Array.from({length:48},(_,n)=>req.after+n+1)});
 if(!Array.isArray(m)||m.length>48)throw Error('invalid_response');
 const hits=m.map(x=>observe(x,req)).filter(Boolean);
 return hits.length===0?{state:'not_observed'}:hits.length!==1?{state:'ambiguous'}:{state:'matched',receipt:hits[0]};
}
module.exports={validate,observe,findVideoReceipt};
