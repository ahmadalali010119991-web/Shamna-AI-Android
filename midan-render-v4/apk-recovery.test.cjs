'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {validateApkRef,readApk}=require('./apk-recovery.cjs');
const r={channel:'maydan_alkhabar',peerId:'4321446340',messageId:1875,expectedBytes:1024};
const b=Buffer.alloc(1024);b.set([80,75,3,4]);
const hash=crypto.createHash('sha256').update(b).digest('hex');
const message=()=>({id:1875,peerId:{channelId:'4321446340'},editDate:100,media:{document:{id:'123456789',size:1024,attributes:[{className:'DocumentAttributeFilename',fileName:'release.apk'}]}}});
function client({msgs=[message(),message()],bytes=b,peer='4321446340'}={}){let n=0;return {getEntity:async()=>({className:'Channel',id:peer}),getMessages:async()=>[msgs[Math.min(n++,msgs.length-1)]],iterDownload:async function*(){yield bytes.subarray(0,7);yield bytes.subarray(7);}};}
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'apk-test-'));
 try{
 assert.throws(()=>validateApkRef({...r,channel:'other'}),/INVALID_APK_REF/);
 assert.throws(()=>validateApkRef({...r,expectedBytes:20971521}),/INVALID_APK_REF/);
 const got=await readApk(client(),{...r,expectedSha256:hash},path.join(dir,'ok.apk'));assert.equal(got.sha256,hash);assert.equal(got.verification,'bytes-only');
 await assert.rejects(readApk(client({peer:'1'}),r,path.join(dir,'peer.apk')),/APK_PEER_MISMATCH/);
 await assert.rejects(readApk(client({bytes:b.subarray(0,1000)}),r,path.join(dir,'short.apk')),/APK_INCOMPLETE_OR_INVALID/);
 await assert.rejects(readApk(client(),{...r,expectedSha256:'0'.repeat(64)},path.join(dir,'hash.apk')),/APK_HASH_MISMATCH/);
 const changed=message();changed.editDate=101;
 await assert.rejects(readApk(client({msgs:[message(),changed]}),r,path.join(dir,'changed.apk')),/APK_CHANGED/);
 const wrong=message();wrong.media.document.attributes[0].fileName='video.mp4';
 await assert.rejects(readApk(client({msgs:[wrong]}),r,path.join(dir,'bad.apk')),/APK_DOCUMENT_MISMATCH/);
 const restricted=message();restricted.noforwards=true;
 await assert.rejects(readApk(client({msgs:[restricted]}),r,path.join(dir,'restricted.apk')),/APK_MESSAGE_MISMATCH/);
 console.log('APK recovery: 9 checks passed; no Telegram access or publication in unit test');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
