import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const moduleText=await readFile(new URL('./awareness-postgres-diagnostic.mjs',import.meta.url),'utf8');
const source=moduleText.replace(/^import .*$/gm,'');
const combined=`const postgres=()=>globalThis.testSql;
const checkOriginalAsset=async()=>({status:'ok',bytes:new Uint8Array(64)});
const damascusSlot=()=> '2026-12-10';\n`+"async function dispatchSlot(kind, {ledger, getVerifiedAsset, sendPhoto, digest}) {\n if (!['fx','gold','fuel','awareness'].includes(kind)) return {state:'invalid_kind'};\n const asset=await getVerifiedAsset(kind);\n if (!asset?.verified || !(asset.bytes instanceof Uint8Array) || asset.bytes.byteLength<64 ||\n     !asset.validUntil || !/^[a-f0-9]{64}$/.test(asset.sha256||'') ||\n     await digest(asset.bytes)!==asset.sha256) return {state:'no_verified_asset'};\n const attempt=await ledger.claim({kind, sha256:asset.sha256, asOf:asset.asOf??null,\n   validUntil:asset.validUntil, cycle:asset.cycle??null,image:asset.image??null});\n if (!attempt) return {state:'not_claimed'};\n if (!await ledger.beginSend(attempt,asset.sha256)) return {state:'closed_before_send'};\n let outcome;\n try {outcome=await sendPhoto({kind,bytes:asset.bytes,caption:asset.caption,markup:asset.markup});}\n catch {await ledger.finishWithoutReceipt(attempt,false);return {state:'uncertain'};}\n if(outcome?.definitivelyNotSent===true){await ledger.finishWithoutReceipt(attempt,true);return {state:'failed'};}\n if(outcome?.receipt&&await ledger.confirm(attempt,outcome.receipt))return {state:'sent',messageId:outcome.receipt.message_id};\n await ledger.finishWithoutReceipt(attempt,false);return {state:'uncertain'};\n}\n"+source;
const {runPgAwareness}=await import('data:text/javascript;base64,'+Buffer.from(combined).toString('base64'));
const sha=createHash('sha256').update(new Uint8Array(64)).digest('hex');
const env={AWARENESS_ENABLED:'1',AWARENESS_PG_ENABLED:'1',TELEGRAM_CHAT_ID:'@maydan_alkhabar',TELEGRAM_BOT_TOKEN:'test-token',SENDER_DB:{connectionString:'mock'}};
const manifest=[{id:1,sha256:sha,type:'image/png',caption:'نص اختباري'}];
const ok={ok:true,result:{caption:manifest[0].caption,message_id:7}};
for(const [label,response,receiptAccepted,result,expectedStatus] of [
 ['transport_timeout',()=>{throw new DOMException('timeout','TimeoutError');},true,'uncertain',null],
 ['transport_error',()=>{throw new TypeError('simulated');},true,'uncertain',null],
 ['invalid_response_json',()=>new Response('bad',{status:502}),true,'uncertain',502],
 ['telegram_rejected',()=>Response.json({ok:false,error_code:403},{status:403}),true,'failed',403],
 ['telegram_response_unverified',()=>Response.json({ok:false,error_code:500},{status:502}),true,'uncertain',502],
 ['caption_mismatch',()=>Response.json({ok:true,result:{caption:'not original',message_id:7}}),true,'uncertain',200],
 ['receipt_rejected',()=>Response.json(ok),false,'uncertain',200],
 ['receipt_confirmed',()=>Response.json(ok),true,'sent',200],
 ['receipt_database_error',()=>Response.json(ok),'throws','throws',200],
]) {
 let writes=[], sends=0;
 const sql=async(q,...v)=>{
  const t=q.join('?');
  if(t.includes('next_awareness'))return [{item:{image:1,digest:sha,closeAt:'future',cycle:1}}];
  if(t.includes('claim_awareness'))return [{token:'00000000-0000-4000-8000-000000000001'}];
  if(t.includes('begin_awareness'))return [{ok:true}];
  if(t.includes('confirm_awareness')){if(receiptAccepted==='throws')throw new Error('simulated');return [{ok:receiptAccepted}];}
  if(t.includes('record_awareness')){writes.push(v.slice(1));return [];}
  if(t.includes('stop_awareness'))return [];
  throw new Error(t);
 };
 sql.json=x=>x;sql.end=async()=>{};globalThis.testSql=sql;
 const run=runPgAwareness(env,manifest,Date.now(),()=>{sends++;return response();});
 if(result==='throws')await assert.rejects(run);else assert.equal((await run).status,result);
 assert.equal(sends,1,label);assert.deepEqual(writes,[[label,expectedStatus]],label);
}
console.log('PASS: 9 diagnostic outcomes; existing send and receipt behavior preserved without retries');
