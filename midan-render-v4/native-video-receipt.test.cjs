const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{findVideoReceipt,validate}=require('./native-video-receipt.cjs');
const now=Date.now();
const ref={after:3071,articleId:'private-source99-196',captionSha256:createHash('sha256').update('خبر موثّق').digest('hex'),videoBytes:15837156,observedAt:now};
const match={id:3072,peerId:{channelId:'4321446340'},date:Math.floor(now/1000),message:'خبر\u200f  موثّق',media:{document:{size:15837156,mimeType:'video/mp4',attributes:[{className:'DocumentAttributeVideo'}]}},replyMarkup:{rows:[{buttons:[{url:'https://midan-archive.midan-khabar.workers.dev/open.html?article=private-source99-196'}]}]}};
const mock=values=>({getEntity:async name=>{assert.equal(name,'maydan_alkhabar');return{id:'4321446340',className:'Channel'}},getMessages:async(e,p)=>{assert.equal(p.ids.length,48);assert.equal(p.ids[0],3072);return values}});
test('verify only exact app link, original caption and bytes in the pinned channel',async()=>{
 const d=await findVideoReceipt(mock([match]),ref,()=>now);
 assert.equal(d.state,'matched');assert.equal(d.receipt.messageId,3072);
});
test('wrong article, peer, media, date, id and conflicting matches all fail closed',async()=>{
 const msgs=[{...match,replyMarkup:null},{...match,peerId:{channelId:'444'}},{...match,date:1},{...match,message:'نص مختلف'},{...match,id:3200},{...match,media:{document:{...match.media.document,size:1000}}}];
 assert.equal((await findVideoReceipt(mock(msgs),ref,()=>now)).state,'not_observed');
 assert.equal((await findVideoReceipt(mock([match,{...match,id:3073}]),ref,()=>now)).state,'ambiguous');
 assert.throws(()=>validate({...ref,observedAt:now-10801000},now));
});
