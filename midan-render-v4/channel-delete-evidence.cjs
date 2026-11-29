'use strict';
// Read-only evidence adapter. Never deletes Telegram or site content.
function nativeDeleteEvidence(update){
 if(update?.className!=='UpdateDeleteChannelMessages'||String(update.channelId||'')!=='4321446340')return null;
 const pts=update.pts,count=update.ptsCount,ids=update.messages;
 if(!Number.isSafeInteger(pts)||pts<1||pts>2147483647||!Number.isSafeInteger(count)||count<1||count>pts||!Array.isArray(ids)||ids.length<1||ids.length>100||ids.some(x=>!Number.isSafeInteger(x)||x<1||x>=100000000))throw Error('INVALID_DELETE_EVENT');
 const unique=[...new Set(ids)].sort((a,b)=>a-b);
 if(unique.length!==ids.length)throw Error('DUPLICATE_DELETE_IDS');
 return {peerId:'4321446340',pts,ptsCount:count,ids:unique};
}
async function attachDeleteObserver(client,{onEvidence,onFailure}){
 if(typeof onEvidence!=='function'||typeof onFailure!=='function')throw Error('EVIDENCE_SINK_REQUIRED');
 const peer=await client.getEntity('maydan_alkhabar');
 if(peer?.className!=='Channel'||String(peer.id)!=='4321446340')throw Error('CHANNEL_IDENTITY_MISMATCH');
 let stopped=false,active=0;const running=new Map();
 const handler=async update=>{
  if(stopped)return;
  let e;
  try{e=nativeDeleteEvidence(update)}catch{await onFailure({code:'INVALID_DELETE_EVENT'});return;}
  if(!e)return;
  const key=String(e.pts),payload=JSON.stringify(e);
  if(running.has(key)){
   if(running.get(key)!==payload)await onFailure({code:'PTS_CONFLICT',pts:e.pts});
   return;
  }
  if(active>=8){await onFailure({code:'BACKPRESSURE',pts:e.pts});return;}
  running.set(key,payload);active++;
  try{if(await onEvidence(e)!==true)await onFailure({code:'EVIDENCE_NOT_DURABLE',pts:e.pts});}
  catch{await onFailure({code:'EVIDENCE_NOT_DURABLE',pts:e.pts});}
  finally{active--;running.delete(key);}
 };
 client.addEventHandler(handler);
 return ()=>{stopped=true;client.removeEventHandler(handler);};
}
module.exports={nativeDeleteEvidence,attachDeleteObserver};
