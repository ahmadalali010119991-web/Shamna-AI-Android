import test from 'node:test';
import assert from 'node:assert/strict';
import {verify,promote} from './safe-publisher-deploy.mjs';
const old='00000000-0000-4000-8000-000000000001';
const next='00000000-0000-4000-8000-000000000002';
const base = Object.entries({DB:'d1',SENDER_DB:'hyperdrive',TELEGRAM_BOT_TOKEN:'secret_text',
  TELEGRAM_CHAT_ID:'plain_text',TELEGRAM_WEBHOOK_SECRET:'secret_text',LIVE_SEND:'plain_text',
  LEGACY_NEWS_DISABLED:'plain_text',CARD_RENDERER:'service'}).map(([name,type])=>({name,type}));
base[0].id='production-db';
base[5].text='1';
const version=(id,bs=base)=>({id,resources:{bindings:structuredClone(bs)}});
test('refuses the exact unbound upload failure',()=>assert.throws(()=>verify(version(old),version(next,[])),/TELEGRAM_BOT_TOKEN/));
test('rejects a replacement DB and a disabled sender',()=>{
  const modified=structuredClone(base); modified[0].id='different-db'; modified[5].text='0';
  assert.throws(()=>verify(version(old),version(next,modified)),/binding: DB.*binding: LIVE_SEND/);
});
test('preserves optional bindings as well as the mandatory ones',()=>assert.throws(()=>verify(version(old),version(next,base.slice(0,-1))),/CARD_RENDERER/));
test('allows a new binding without changing the existing ones',()=>assert.deepEqual(
  verify(version(old),version(next,[...base,{name:'GUARD',type:'plain_text'}])),{preserved:8,added:1}));
function apiFixture({race=false,empty=false}={}){
  let current=old, id='one', reads=0, writes=0;
  return { writes:()=>writes, api:async (method,path,body)=>{
    if(path.startsWith('/versions/')) return path.endsWith(old)?version(old):version(next,empty?[]:base);
    if(method==='POST') {writes++;current=body.versions[0].version_id; id='two'; return {id};}
    reads++;
    return {deployments:[{id:race&&reads===2?'newer-deployment':id,versions:[{version_id:current,percentage:100}]}]};
  }};
}
test('dry-run never writes',async()=>{const f=apiFixture();assert.equal((await promote(f.api,next,old)).mode,'checked_only');assert.equal(f.writes(),0);});
test('unsafe deployment never writes',async()=>{const f=apiFixture({empty:true});await assert.rejects(promote(f.api,next,old,true),/dropped/);assert.equal(f.writes(),0);});
test('stops when another deployment races the staged release',async()=>{const f=apiFixture({race:true});await assert.rejects(promote(f.api,next,old,true),/changed during/);assert.equal(f.writes(),0);});
test('promotes and verifies a fully bound version',async()=>{const f=apiFixture();assert.equal((await promote(f.api,next,old,true)).deployment,'two');assert.equal(f.writes(),1);});
