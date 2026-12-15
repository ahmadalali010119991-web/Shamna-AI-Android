import {recoverHeld} from "./backup-recovery-core.mjs";
import assert from "node:assert/strict";
async function runRecoveryTests(){
 const payload=JSON.stringify({synthetic:true,neverPublish:true,text:"probe"}),hash="a".repeat(64),mh="b".repeat(64);
 const row={event_id:"probe-1",destination:"prisma",message_id:"1",source_version:"1",state:"acked",payload_text:payload,content_hash:hash};
 const checkpoint={checkpoint_seq:2,created_ms:900,item_count:1,manifest_text:JSON.stringify([row]),manifest_hash:mh};
 const digest=async s=>s===payload?hash:mh;
 const checks=[];
 async function run(name,opts,want,reason){
 let calls=0;
 const r=await recoverHeld({authority:{acquire:async()=>({owner:"backup-probe",epoch:2}),valid:async()=>true,...opts?.authority},backup:{latest:async()=>({...checkpoint,...opts?.cp}),...opts?.backup},restore:{held:async()=>{calls++;return {epoch:2,checkpoint_seq:2,held_count:1,sendable_count:0,verified:true,...opts?.stored}}},digest,nowMs:1000,maxAgeMs:200,primaryDown:true,owner:"backup-probe",...opts?.input});
 checks.push({name,pass:r.status===want&&r.send===false&&(!reason||r.reason===reason)&&(!opts?.noRestore||calls===0),status:r.status,reason:r.reason});
 }
 await run("verified independent restore",{},"restored_held");
 await run("primary available",{input:{primaryDown:false},noRestore:true},"hold","primary_not_confirmed_down");
 await run("unknown primary status",{input:{primaryDown:undefined},noRestore:true},"hold","primary_not_confirmed_down");
 await run("authority unavailable",{authority:{acquire:async()=>{throw Error()}},noRestore:true},"hold","dependency_unavailable");
 await run("concurrent recovery blocked",{authority:{acquire:async()=>null},noRestore:true},"hold","no_authoritative_lease");
 await run("stale checkpoint",{cp:{created_ms:700},noRestore:true},"hold","stale_checkpoint");
 await run("future timestamp",{cp:{created_ms:1001},noRestore:true},"hold","stale_checkpoint");
 await run("older checkpoint refused",{input:{minimumSeq:3},noRestore:true},"hold","checkpoint_rollback");
 await run("manifest checksum mismatch",{cp:{manifest_hash:"c".repeat(64)},noRestore:true},"hold","manifest_integrity");
 await run("partial manifest",{cp:{item_count:2},noRestore:true},"hold","count_mismatch");
 await run("duplicate rows",{cp:{manifest_text:JSON.stringify([row,row]),item_count:2},noRestore:true},"hold","duplicate_row");
 await run("unsafe payload",{cp:{manifest_text:JSON.stringify([{...row,payload_text:'{"synthetic":false}'}])},noRestore:true},"hold","unsafe_payload");
 await run("row checksum mismatch",{cp:{manifest_text:JSON.stringify([{...row,content_hash:"c".repeat(64)}])},noRestore:true},"hold","row_integrity");
 await run("lease lost before restore",{authority:{valid:async()=>false},noRestore:true},"hold","lease_lost");
 await run("restore verification missing",{stored:{verified:false}},"hold","restore_unverified");
 await run("partial restored rows",{stored:{held_count:0}},"hold","restore_unverified");
 await run("sendable rows forbidden",{stored:{sendable_count:1}},"hold","restore_unverified");
 await run("wrong epoch",{stored:{epoch:1}},"hold","restore_unverified");
 let valid=0;await run("lease lost after held restore",{authority:{valid:async()=>++valid===1}},"hold","lease_lost_after_restore");
 return {passed:checks.filter(x=>x.pass).length,total:checks.length,failed:checks.filter(x=>!x.pass)};
}
const result=await runRecoveryTests();console.log(JSON.stringify(result));assert.equal(result.failed.length,0);
