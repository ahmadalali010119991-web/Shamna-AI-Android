'use strict';
const assert=require('node:assert/strict');const fs=require('node:fs/promises');const {createHash}=require('node:crypto');
const {readAndPrepare}=require('./native-reader.cjs');
const buf=Buffer.alloc(64,7),hash=createHash('sha256').update(buf).digest('hex');
const ref={channel:'maydan_alkhabar',peerId:'4321446340',messageId:1793,expectedBytes:64,expectedEditedAt:123,expectedDocumentId:'444'};
const message=()=>({id:1793,peerId:{channelId:4321446340n},editDate:123,media:{document:{id:444n,size:64n,mimeType:'video/mp4',attributes:[{className:'DocumentAttributeVideo'}]}}});
function client({peer='4321446340',get=message,parts=[buf]}={}){return {getEntity:async()=>({className:'Channel',id:peer}),getMessages:async()=>[get()],iterDownload:async function*(){yield* parts;}};}
let targetSeen=null;
async function prepare(file,options){targetSeen=options.targetBytes;assert.deepEqual(await fs.readFile(file),buf);return {file,mode:'original',originalBytes:64,bytes:64,originalSha256:hash,sha256:hash,dispose(){}};}
(async()=>{let n=0;const r=await readAndPrepare(client(),ref,{prepare});assert.equal(targetSeen,18000000,'MTProto reader passes the transport headroom target');assert.equal(r.documentId,'444');assert.equal(r.sha256,hash);await r.dispose();await assert.rejects(fs.stat(r.file),{code:'ENOENT'});n++;
for(const [name,c,q,err] of [
 ['wrong channel',client(),{...ref,channel:'other'},'UNAPPROVED_REF'],
 ['wrong peer',client({peer:'123'}),ref,'PEER_IDENTITY_MISMATCH'],
 ['wrong size',client(),{...ref,expectedBytes:65},'MEDIA_IDENTITY_MISMATCH'],
 ['wrong revision',client(),{...ref,expectedEditedAt:124},'MEDIA_IDENTITY_MISMATCH'],
 ['incomplete',client({parts:[buf.subarray(0,63)]}),ref,'DOWNLOAD_INCOMPLETE'],
 ['overflow',client({parts:[buf,buf]}),ref,'DOWNLOAD_SIZE_MISMATCH'],
 ['replaced',client({get:(()=>{let i=0;return ()=>{const m=message();if(i++>0)m.media.document.id=445n;return m}})()}),{...ref,expectedDocumentId:null},'DOCUMENT_REPLACED'],
 ['not video',client({get:()=>({...message(),media:{}})}),ref,'NATIVE_VIDEO_REQUIRED'],
 ['restricted',client({get:()=>({...message(),noforwards:true})}),ref,'RESTRICTED_MEDIA']
]){await assert.rejects(readAndPrepare(c,q,{prepare}),{message:err},name);n++}console.log(JSON.stringify({passed:n,realTelegram:false,synthetic:true}));})().catch(e=>{console.error(e);process.exitCode=1;});
