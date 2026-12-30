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
