import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderApprovedPrice,validate,slotKinds} from './hasibat-render.mjs';
const stamp=Date.parse('2026-12-06T07:00:00+03:00'), t=new Date(stamp-60000).toISOString();
const fixture={kind:'currency',source:'https://sp-today.com/currencies',provider:'SP Today',market:'damascus',publishable:true,sourceUnit:'SYP_NEW',oldPerNew:100,sourceUpdatedAt:t,rows:[
 {code:'USD',buyNew:154,sellNew:155,sourceUpdatedAt:t},{code:'EUR',buyNew:170,sellNew:171,sourceUpdatedAt:t},{code:'TRY',buyNew:3,sellNew:3.1,sourceUpdatedAt:t}]};
test('only exact canonical sources allowed into card rendering',()=>{
 assert.equal(validate(fixture,'currency',stamp).asOf,Date.parse(t));
 assert.throws(()=>validate({...fixture,source:'https://not-the-operator.example/currencies'},'currency',stamp),/canonical-contract/);
 assert.throws(()=>validate({...fixture,sourceUnit:'SYP_OLD'},'currency',stamp),/canonical-contract/);
 assert.throws(()=>validate(fixture,'currency',stamp+15*60000),/stale-or-future/);
});
test('stale source returns safely before touching asset providers',async()=>{
 const urls=[];
 const f=async url=>{urls.push(url);return Response.json({publishable:false},{status:503});};
 assert.equal(await renderApprovedPrice('fx',{fetcher:f,clock:()=>stamp}),null);
 assert.deepEqual(urls,['https://hasibat-web-pilot.hasibat-al-lira-services.workers.dev/api/original-prices/currency']);
});
test('existing Damascus windows include 07:00 currencies; avoid off-schedule',()=>{
 assert.deepEqual(slotKinds(stamp,stamp),['fx']);
 assert.deepEqual(slotKinds(stamp+120000,stamp+120000),[]);
 assert.deepEqual(slotKinds(stamp+7200000,stamp+7200000),['gold','fuel']);
});
test('source diagnostics separate stale data, fetch failure and recovery on retry',async()=>{
 const {readFeed}=await import('./hasibat-render.mjs');
 const seen=[];
 const observe=(...event)=>seen.push(event);
 const options={clock:()=>stamp,observe};
 const stale=()=>Response.json({error:'canonical_source_stale',sourceUpdatedAt:t},{status:503});
 assert.equal(await readFeed('currency',{...options,fetcher:stale}),null);
 await assert.rejects(readFeed('currency',{...options,fetcher:()=>{throw Error('offline');}}));
 const recovered=await readFeed('currency',{...options,fetcher:()=>Response.json(fixture)});
 assert.equal(recovered.asOf,Date.parse(t));
 assert.deepEqual(seen,[['currency','source_stale',t],['currency','source_fetch_failed',null],['currency','source_verified',t]]);
});

test('a later retry in the same hour is eligible, never the previous hour',()=>{
 for(let minutes of [30,40,50,55,60]){const when=stamp+minutes*60000;assert.deepEqual(slotKinds(when,when),minutes===60?[]:['fx'])}
});
test('refuse data whose oldest timestamp differs from the declared one',()=>{
 assert.throws(()=>validate({...fixture,sourceUpdatedAt:new Date(stamp-1000).toISOString()},'currency',stamp),/timestamp-mismatch/);
});

import {createPriceRunner} from './hasibat-render.mjs';
test('unpublishable quote never occupies the renderer even if news is busy',async()=>{
 let calls=0;
 const run=createPriceRunner({tryEnter(){calls++;return false;},leave(){throw Error('not held');}});
 const log=[];
 const fetcher=async()=>Response.json({error:'canonical_source_stale',sourceUpdatedAt:t},{status:503});
 assert.equal(await run('fx',{clock:()=>stamp,fetcher,observe:(_,s)=>log.push(s)}),null);
 assert.deepEqual(log,['source_stale']);assert.equal(calls,0);
});
test('news can finish during a short wait and releases are balanced after exceptions', async()=>{
 let n=0,held=0,t0=0,finish=false;
 const run=createPriceRunner({tryEnter(){n++;if(t0<225)return false;held++;return true},leave(){held--;},
  wait:async ms=>{t0+=ms},render:async(_,opts)=>{
   if(!await opts.enter(100000,t))return null;
   assert.equal(held,1);
   if(!finish)throw Error('render fault');
   return 'done';
  }});
 await assert.rejects(run('gold',{clock:()=>t0}),/render fault/);
 assert.equal(held,0);assert.equal(n,4);finish=true;
 assert.equal(await run('gold',{clock:()=>t0}),'done');
 assert.equal(held,0);assert.equal(n,5);
});
test('never waits beyond the time budget, starts on a short quote or renders after disconnect',async()=>{
 let now=0,expires=100000;
 const log=[],opts={observe:(_,s)=>log.push(s),clock:()=>now};
 const run=createPriceRunner({tryEnter(){return false;},leave(){assert.fail()},wait:async ms=>{now+=ms;},render:async(_,o)=>o.enter(expires,t)});
 assert.equal(await run('fuel',opts),false);assert.equal(now,3500);
 expires=now+20000;assert.equal(await run('fx',opts),false);
 assert.equal(await run('gold',{...opts,cancelled:()=>true}),false);
 assert.deepEqual(log,['renderer_busy','expired_before_render','client_disconnected']);
});
test('deduplicate identical concurrent requests, serialize different cards',async()=>{
 let held=false,maxActive=0,active=0,resolve,ready;
 const started=new Promise(r=>ready=r);
 const wait=new Promise(r=>resolve=r);
 const run=createPriceRunner({tryEnter(){if(held)return false;held=true;return true;},leave(){assert(held);active--;held=false;},
  render:async(k,o)=>{if(!await o.enter(Date.now()+80000,t))return null;active++;maxActive=Math.max(maxActive,active);
   if(k==='gold'){ready();await wait;}return k;}});
 const gold=run('gold');await started;
 assert.equal(await run('gold'),null);const fuel=run('fuel');resolve();
 assert.deepEqual(await Promise.all([gold,fuel]),['gold','fuel']);assert.equal(maxActive,1);assert.equal(active,0);
});
