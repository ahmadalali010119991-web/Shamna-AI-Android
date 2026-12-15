import {replicateOne} from "./replication-core.mjs";
import assert from "node:assert/strict";
async function runTests(){
 const payload=JSON.stringify({synthetic:true,neverPublish:true,text:"test"}),h="a".repeat(64),base={event_id:"probe",destination:"prisma",lease_token:"lease-1",payload_text:payload,content_hash:h};
 const checks=[];
 async function run(name,opts,want,ackWant=0,conflictWant=0){
  let a=0,c=0,w=0;const journal={claim:async()=>({...base,...opts?.row}),ack:async()=>{a++;return opts?.ack!==false},conflict:async()=>{c++;return opts?.conflict!==false},...opts?.journal};
  const dest={putIfAbsent:async()=>{w++;if(opts?.writeError)throw Error("write")},read:async()=>{if(opts?.readError)throw Error("read");return opts&&"read" in opts?opts.read:payload}};
  const r=await replicateOne({journal,destinations:{prisma:dest},digest:async s=>s===payload?h:"b".repeat(64),destination:"prisma",eventId:"probe",leaseToken:"lease-1",...opts?.input});checks.push({name,pass:r.status===want&&a===ackWant&&c===conflictWant,status:r.status});
 }
 await run("verified write and read",{ },"acked",1);
 await run("no available lease",{journal:{claim:async()=>null}},"not_claimed");
 await run("claim unavailable",{journal:{claim:async()=>{throw Error()}}},"claim_failed");
 await run("wrong lease",{row:{lease_token:"old"}},"invalid_claim");
 await run("wrong destination",{row:{destination:"turso"}},"invalid_claim");
 await run("wrong event",{row:{event_id:"other"}},"invalid_claim");
 await run("hash mismatch",{row:{content_hash:"b".repeat(64)}},"source_integrity_failure");
 await run("non synthetic",{row:{payload_text:'{"synthetic":false}'}},"unsafe_payload");
 await run("write failed",{writeError:true},"retry_after_lease");
 await run("read failed",{readError:true},"retry_after_lease");
 await run("missing read",{read:null},"readback_unavailable");
 await run("different bytes",{read:"different"},"conflict",0,1);
 await run("conflict with expired lease",{read:"different",conflict:false},"lease_lost",0,1);
 await run("ack with expired lease",{ack:false},"lease_lost",1);
 await run("unknown destination",{input:{destination:"other"}},"invalid_input");
 return {passed:checks.filter(x=>x.pass).length,total:checks.length,failed:checks.filter(x=>!x.pass)};
}
const result=await runTests();console.log(JSON.stringify(result));assert.equal(result.failed.length,0);
