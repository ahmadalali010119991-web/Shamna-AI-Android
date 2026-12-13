'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {sourcePolicy,brandVideo}=require('./facebook-video-brand.cjs');
const {fingerprint}=require('./video-fingerprint.cjs');
// reserve is a trusted server-side callback to reserve_video_delivery_v2.
// A "prepared" result is not evidence of delivery. The caller must store the
// output durably before submitting it, and reconcile any ambiguous receipt.
async function prepareVideo({input,output,sourceKey,position=1,mediaRightsVerified,reserve}){
 if(!sourcePolicy(sourceKey).allowed||mediaRightsVerified!==true||!Number.isInteger(position)||position<1||position>30||typeof reserve!=='function')return {state:'rejected'};
 if(path.resolve(input)===path.resolve(output))throw Error('output_must_be_new');
 const original=await fingerprint(input);
 const branded=await brandVideo(input,output,sourceKey);
 let keep=false;
 try{
  if(branded.originalSha256!==original.sha256)throw Error('input_changed');
  const decision=await reserve(sourceKey,position,original.sha256,original.durationMs,original.version,original.frames);
  if(decision!=='reserved'){
   if(typeof decision!=='string'||!/^(duplicate_public|duplicate_visual|source_changed|rejected|existing_(reserved|submitted|published|unknown|failed))$/.test(decision))throw Error('invalid_reservation_response');
   return {state:decision,sourceKey,position};
  }
  keep=true;
  return {state:'prepared',sourceKey,position,original,branded,output};
 }finally{if(!keep)await fs.rm(output,{force:true});}
}
module.exports={prepareVideo};
