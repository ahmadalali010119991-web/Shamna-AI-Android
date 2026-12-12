import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {providerBudget,quotaProvider,woopDailyQuotaDenied} from '../quota-policy.mjs';
import {reconcile} from '../facebook-delivery.mjs';
const src=readFileSync(new URL('../worker.mjs',import.meta.url),'utf8');
const usage=src.match(/const \[usage\]=await q\(tx,"([^"]+)"\);/)[1];
const pick=src.match(/const \[r\]=await q\(tx,"(select o.message_id[^"]+)"/)[1];
const defer=src.match(/q\(sql,"(update midan_facebook.outbox set state='pending',diagnostic='woop_daily_quota'[^"]+)"/)[1];
const claim=src.match(/q\(tx,"(update midan_facebook.outbox set job=\$1[^"]+)"/)[1];
const db=new PGlite();after(()=>db.close());
await db.exec(`create schema midan_facebook; create table midan_facebook.outbox(
message_id integer primary key, job jsonb default '{}', state text, provider text, diagnostic text,attempted_at timestamptz, updated_at timestamptz default now(), next_check timestamptz default now(), studio_attempts int default 0,
lease_until timestamptz,attempt uuid,checks int default 0,provider_id text,external_url text);`);
const id='abce4899-0000-4000-8000-0123456789ab';
const next='abce4899-0000-4000-8000-0123456789ad';
const denial='Your organization can publish 15 Facebook posts per 24 hours. Retry the post later.';
const child={deliveryStatus:'FAILED',socialAccountId:'204727252389199872',errorMessage:denial};
async function fill(n,provider,state,offset=0){
  for(let i=1;i<=n;i++)await db.query("insert into midan_facebook.outbox(message_id,job,provider,state,attempted_at,updated_at) values($1,'{\"priority\":\"normal\",\"kind\":\"news\"}',$2,$3,now()-interval '10 minutes',now()-interval '9 minutes')",[offset+i,provider,state]);
}
async function budget(){return providerBudget((await db.query(usage)).rows[0],250)}
function deny(c){return woopDailyQuotaDenied({...child,...c})}
test('real quota rejection only with definitive FAILED and no receipt',()=>{
 assert.equal(deny({}),true);
 for(const x of [{deliveryStatus:'SENDING'},{deliveryStatus:'PUBLISHED'},{externalPostId:'1'},{externalPostUrl:'https://facebook.com/1'},{errorMessage:'Other issue'}])assert.equal(deny(x),false);
});
test('failed reconciliation exposes a sanitized confirmation signal',async()=>{
 const actual=await reconcile('woop','1',{WOOPSOCIAL_API_KEY:'fake'},async()=>Response.json({socialAccountPosts:[child]}));
 assert.deepEqual(actual,{state:'failed',externalUrl:null,quotaDenied:true})
});
test('15 reserved or published Woop acceptances, not old rejected counts, redirect ordinary work to Buffer',async()=>{
 await fill(14,'woop','published');await fill(135,'woop','failed',50);
 assert.equal((await budget()).woop,true);
 await fill(1,'woop','sending',200);
 assert.equal(quotaProvider('woop',await budget(),false),'buffer');
 await fill(30,'buffer','published',250);
 assert.equal(quotaProvider('woop',await budget(),false),null);
 assert.equal(quotaProvider('buffer',await budget(),true),'buffer');
 await fill(5,'buffer','published',300);
 assert.equal(quotaProvider('buffer',await budget(),true),null);
});
test('explicit rejection queues same row, prevents double reset, blocks its provider, never touches published rows',async()=>{
 await db.exec('truncate midan_facebook.outbox');
 await db.query("insert into midan_facebook.outbox(message_id,state,provider,provider_id,attempt,attempted_at,checks) values(1,'submitted','woop','receipt-id',$1,now(),2),(2,'published','woop','published-id',$1,now(),1)",[id]);
 await db.query(defer,[1,id,'submitted',null]);
 await db.query(defer,[1,id,'submitted','fake']);
 await db.query(defer,[2,id,'submitted',null]);
 let rows=(await db.query('select * from midan_facebook.outbox order by message_id')).rows;
 assert.equal(rows[0].state,'pending');assert.equal(rows[0].provider_id,'receipt-id');assert.equal(rows[1].state,'published');
 assert.equal(quotaProvider('woop',await budget(),false),'buffer');
 assert.equal((await db.query(pick,[true,true])).rows.length,0);
 await db.query("update midan_facebook.outbox set next_check=now()-interval '1 second' where message_id=1");
 assert.equal((await db.query(pick,[true,true])).rows[0].message_id,1);
 await db.query(claim,['{}','buffer',next,1,false]);
 rows=(await db.query('select * from midan_facebook.outbox order by message_id')).rows;
 assert.equal(rows[0].attempt,next);assert.equal(rows[0].checks,0);assert.equal(rows[0].provider_id,null);
 assert.equal(rows[1].provider_id,'published-id');
});
test('monthly allowance and cooldowns cannot leak to the other provider',()=>{
 assert.deepEqual(providerBudget({woop_day:0,buffer_daily:0,buffer:250,woop_cooling:true},250),{woop:false,buffer:false,bufferRoutine:false});
 assert.equal(quotaProvider('buffer',providerBudget({woop_day:14,buffer_daily:8,buffer:35,buffer_cooling:true},250),true),'woop');
});

test('missing Woop credentials cannot disable healthy Buffer or select Woop',()=>{
 const u={woop_day:0,buffer_daily:0,buffer:0};
 const b=providerBudget(u,250,{woop:false,buffer:true});
 assert.equal(b.woop,false);
 assert.equal(quotaProvider('woop',b,false),'buffer');
});
test('missing Buffer credentials cannot disable healthy Woop or select Buffer',()=>{
 const b=providerBudget({woop_day:0,buffer_daily:0,buffer:0},250,{woop:true,buffer:false});
 assert.equal(b.buffer,false);
 assert.equal(quotaProvider('buffer',b,true),'woop');
});
test('no configured providers fails closed',()=>{
 const b=providerBudget({woop_day:0,buffer_daily:0,buffer:0},250,{woop:false,buffer:false});
 assert.equal(quotaProvider('woop',b,false),null);
});
