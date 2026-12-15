import { assessRecovery, assessShadowUpdate, selectCachePolicy } from "./policy.mjs";
import assert from "node:assert/strict";
function runTests(){
const now=1800000000000;
const base={nowMs:now,primaryAvailable:false,job:{message_id:"123",state:"failed",source_at_ms:now-60000,lease_until_ms:now-1000,attempted_at_ms:now-5000},fence:{exclusive:true,authoritative:true,primary_disabled:true,message_id:"123",expires_ms:now+60000,epoch:1},receipt:{status:"not_published",authoritative:true,message_id:"123",all_attempts_reconciled:true,checked_at_ms:now-1000}};
const copy=()=>JSON.parse(JSON.stringify(base));
const cases=[
["valid candidate",x=>{}, "candidate"],
["published",x=>x.job.state="published","skip"],
["confirmed receipt",x=>x.receipt.status="published","skip"],
["old news",x=>x.job.source_at_ms=now-14400000,"skip"],
["missing source time",x=>delete x.job.source_at_ms,"hold"],
["future source time",x=>x.job.source_at_ms=now+1,"hold"],
["synthetic",x=>x.job.synthetic=true,"hold"],
["hold",x=>x.job.state="hold","hold"],
["manual video",x=>x.job.state="manual_video","hold"],
["sending",x=>x.job.state="sending","hold"],
["submitted",x=>x.job.state="submitted","hold"],
["unknown",x=>x.job.state="unknown","hold"],
["preparing",x=>x.job.state="preparing","hold"],
["primary alive",x=>x.primaryAvailable=true,"hold"],
["primary ambiguous",x=>delete x.primaryAvailable,"hold"],
["active lease",x=>x.job.lease_until_ms=now+1,"hold"],
["no fence",x=>delete x.fence,"hold"],
["no exclusive fence",x=>x.fence.exclusive=false,"hold"],
["primary not fenced",x=>x.fence.primary_disabled=false,"hold"],
["expired fence",x=>x.fence.expires_ms=now,"hold"],
["wrong fence identity",x=>x.fence.message_id="456","hold"],
["no receipt",x=>delete x.receipt,"hold"],
["ambiguous receipt",x=>x.receipt.status="unknown","hold"],
["receipt stale",x=>x.receipt.checked_at_ms=now-60001,"hold"],
["receipt before attempt",x=>x.receipt.checked_at_ms=now-6000,"hold"],
["receipt wrong identity",x=>x.receipt.message_id="456","hold"],
["partial reconciliation",x=>x.receipt.all_attempts_reconciled=false,"hold"],
["unsafe numeric id",x=>x.job.message_id=9007199254740992,"hold"],
["out of bigint range",x=>x.job.message_id="9223372036854775808","hold"],
["array ID",x=>x.job.message_id=["123"],"hold"]
];
const shadow={message_id:"123",state:"pending",version:2,content_hash:"a".repeat(64)};
const sc=[
["initial",null,shadow,true],
["duplicate",shadow,{...shadow},false],
["stale",shadow,{...shadow,version:1},false],
["version conflict",shadow,{...shadow,content_hash:"b".repeat(64)},false],
["new version",shadow,{...shadow,version:3,state:"published",receipt_id:"r1"},true],
["published regression",{...shadow,state:"published",receipt_id:"r1"},{...shadow,version:3,state:"pending"},false],
["receipt conflict",{...shadow,state:"published",receipt_id:"r1"},{...shadow,version:3,state:"published",receipt_id:"r2"},false],
["wrong ID",shadow,{...shadow,version:3,message_id:"456"},false],
["bad digest",shadow,{...shadow,version:3,content_hash:"x"},false],
["missing published receipt",shadow,{...shadow,version:3,state:"published"},false],
["oversized snapshot ID",null,{...shadow,message_id:"9223372036854775808"},false]
];
const cc=[["healthy cache",{kind:"archive_read",providerHealthy:true,remainingCommands:5000},true],["quota",{kind:"archive_read",providerHealthy:true,remainingCommands:1000},false],["down",{kind:"render_metadata",providerHealthy:false,remainingCommands:5000},false],["receipt cannot cache",{kind:"publication_receipt",providerHealthy:true,remainingCommands:5000},false],["invalid reserve",{kind:"archive_read",providerHealthy:true,remainingCommands:5000,minimumReserve:NaN},false]];
const results=[...cases.map(([name,mut,want])=>{const x=copy();mut(x);const got=assessRecovery(x);return {name,pass:got.decision===want&&got.send===false}}),...sc.map(([name,p,i,want])=>({name,pass:assessShadowUpdate(p,i).apply===want})),...cc.map(([name,i,want])=>({name,pass:selectCachePolicy(i).useCache===want}))];
return {passed:results.filter(x=>x.pass).length,total:results.length,failed:results.filter(x=>!x.pass)};
}
const summary=runTests();
console.log(JSON.stringify(summary));
assert.equal(summary.failed.length,0);
