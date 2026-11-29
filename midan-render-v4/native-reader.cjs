'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {prepareAdaptiveVideo}=require('./adaptive-video.cjs');
const MAX_BYTES=200*1024*1024;
const PINS=Object.freeze({maydan_alkhabar:'4321446340',private_source99:'4495241987'});
const fail=code=>{throw new Error(code)};
const knownRpc=new Set(['API_ID_INVALID','ACCESS_TOKEN_INVALID','ACCESS_TOKEN_EXPIRED','AUTH_KEY_UNREGISTERED','AUTH_KEY_INVALID','CHANNEL_PRIVATE','CHANNEL_INVALID','USERNAME_INVALID','USERNAME_NOT_OCCUPIED','BOT_METHOD_INVALID','USER_BOT_INVALID','FILE_REFERENCE_EXPIRED','FILE_REFERENCE_INVALID','FILE_ID_INVALID','FLOOD_WAIT','FLOOD_PREMIUM_WAIT','SESSION_REVOKED']);
function stageFailure(stage,e){
 const raw=String(e?.errorMessage||e?.message||'').toUpperCase();
 for(const code of knownRpc)if(raw===code||raw.startsWith(code+'_')||new RegExp('\\b'+code+'\\b').test(raw))return Error(stage+'_'+code);
 if(/TIMEOUT|TIMED.OUT|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|SOCKET|CONNECTION/.test(raw))return Error(stage+'_NETWORK');
 if(e instanceof TypeError)return Error(stage+'_TYPE_ERROR');
 return Error(stage+'_FAILED');
}
async function stage(name,fn){try{return await fn()}catch(e){if(/^[A-Z_]{1,80}$/.test(e?.message||'')&&/^(?:INVALID_|UNAPPROVED_|NATIVE_|RESTRICTED_|PEER_|MEDIA_|MESSAGE_|DOCUMENT_|DOWNLOAD_|WRITE_|OUTPUT_|AUDIO_|UNSUPPORTED_|NON_SQUARE_|BOT_|READER_|TRANSCODE_)/.test(e.message))throw e;throw stageFailure(name,e)}}

function validateRef(ref){
 if(!ref||typeof ref!=='object'||Array.isArray(ref))fail('INVALID_REF');
 const channel=String(ref.channel||'').toLowerCase(),mid=ref.messageId;
 if(!Object.hasOwn(PINS,channel)||String(ref.peerId)!==PINS[channel]||!Number.isSafeInteger(mid)||mid<=0||mid>=2147483648)fail('UNAPPROVED_REF');
 if(!Number.isSafeInteger(ref.expectedBytes)||ref.expectedBytes<64||ref.expectedBytes>MAX_BYTES)fail('INVALID_SIZE');
 if(ref.expectedDocumentId!=null&&!/^[1-9]\d{0,19}$/.test(String(ref.expectedDocumentId)))fail('INVALID_DOCUMENT_ID');
 if(!Number.isSafeInteger(ref.expectedEditedAt)||ref.expectedEditedAt<0)fail('INVALID_REVISION');
 return {channel,mid,peerId:PINS[channel],expectedBytes:ref.expectedBytes,expectedDocumentId:ref.expectedDocumentId==null?null:String(ref.expectedDocumentId),expectedEditedAt:ref.expectedEditedAt};
}
function seconds(value){if(value instanceof Date)return Math.floor(value.getTime()/1000);return Number(value||0);}
function identity(message,ref){
 if(!message||message.id!==ref.mid||String(message.peerId?.channelId||'')!==ref.peerId)fail('MESSAGE_IDENTITY_MISMATCH');
 const doc=message.media?.document;
 if(!doc||!Array.isArray(doc.attributes)||!doc.attributes.some(a=>a.className==='DocumentAttributeVideo')||!/^video\//i.test(doc.mimeType||''))fail('NATIVE_VIDEO_REQUIRED');
 const documentId=String(doc.id||''),size=Number(doc.size?.toString()),editedAt=seconds(message.editDate);
 if(!/^[1-9]\d{0,19}$/.test(documentId)||size!==ref.expectedBytes||!Number.isSafeInteger(size)||editedAt!==ref.expectedEditedAt||(ref.expectedDocumentId!==null&&ref.expectedDocumentId!==documentId))fail('MEDIA_IDENTITY_MISMATCH');
 if(message.noforwards||message.media?.ttlSeconds)fail('RESTRICTED_MEDIA');
 return {documentId,size,editedAt};
}
async function readAndPrepare(client,raw,{prepare=prepareAdaptiveVideo,targetBytes=19000000}={}){
 const ref=validateRef(raw);
 const entity=await stage('MT_RESOLVE',()=>client.getEntity(ref.channel));
 if(String(entity?.id||'')!==ref.peerId||entity?.className!=='Channel'||entity?.noforwards)fail('PEER_IDENTITY_MISMATCH');
 const get=async()=>{const items=await stage('MT_READ',()=>client.getMessages(entity,{ids:[ref.mid]}));return items?.[0]};
 const message=await get(),original=identity(message,ref);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'midan-native-reader-'));
 const input=path.join(dir,'source.mp4');let output=null,closed=false;
 const dispose=async()=>{if(closed)return;closed=true;try{output?.dispose()}finally{await fs.rm(dir,{recursive:true,force:true})}};
 try{
  const fd=await fs.open(input,'wx',0o600);let received=0;
  try{for await(const chunk of client.iterDownload(message)){
   if(!(chunk instanceof Uint8Array)||chunk.length===0||received+chunk.length>original.size)fail('DOWNLOAD_SIZE_MISMATCH');
   let off=0;while(off<chunk.length){const r=await fd.write(chunk,off,chunk.length-off);if(!r.bytesWritten)fail('WRITE_FAILED');off+=r.bytesWritten;}received+=chunk.length;
  }}catch(e){if(['DOWNLOAD_SIZE_MISMATCH','WRITE_FAILED'].includes(e?.message))throw e;throw stageFailure('MT_DOWNLOAD',e)}finally{await fd.close()}
  if(received!==original.size)fail('DOWNLOAD_INCOMPLETE');
  const unchanged=()=>get().then(m=>{const now=identity(m,ref);if(now.documentId!==original.documentId)fail('DOCUMENT_REPLACED')});
  await unchanged();
  output=await stage('TRANSCODE',()=>prepare(input,{targetBytes}));
  if(output.originalBytes!==original.size||!/^[a-f0-9]{64}$/.test(output.originalSha256||'')||!/^[a-f0-9]{64}$/.test(output.sha256||''))fail('OUTPUT_PROOF_INVALID');
  await unchanged();
  return {...output,peerId:ref.peerId,messageId:ref.mid,documentId:original.documentId,editedAt:original.editedAt,dispose};
 }catch(e){await dispose();throw e;}
}
async function connectBot(env=process.env){
 const apiId=Number(env.MIDAN_MT_API_ID),apiHash=String(env.MIDAN_MT_API_HASH||''),token=String(env.MIDAN_MT_BOT_TOKEN||'');
 if(!Number.isSafeInteger(apiId)||apiId<=0||!/^\w{32}$/.test(apiHash)||!/^\d{5,16}:[A-Za-z0-9_-]{20,}$/.test(token))fail('READER_NOT_CONFIGURED');
 const {TelegramClient}=require('teleproto');const {StringSession}=require('teleproto/sessions');
 const {Logger}=require('teleproto/extensions/Logger');
 const client=new TelegramClient(new StringSession(''),apiId,apiHash,{connectionRetries:2,requestRetries:2,floodSleepThreshold:0,baseLogger:new Logger('none')});
 try{await stage('MT_AUTH',()=>client.start({botAuthToken:token}));const me=await stage('MT_IDENTITY',()=>client.getMe());if(!me?.bot||String(me.id)!==token.split(':')[0])fail('BOT_IDENTITY_MISMATCH');return client;}catch(e){await client.disconnect().catch(()=>{});throw e;}
}
module.exports={readAndPrepare,validateRef,identity,connectBot,MAX_BYTES,PINS};
