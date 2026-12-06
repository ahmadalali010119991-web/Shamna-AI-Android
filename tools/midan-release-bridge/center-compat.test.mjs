import {test} from 'node:test';
import assert from 'node:assert/strict';
import {centerOrPinned,compatibleMidanRelease} from './center-compat.mjs';
const fallback={versionCode:16,sha256:'f'.repeat(64),apkUrl:'https://existing.test/baseline.apk'};
const sample={app:'midan',available:true,package:'com.midanalkhabar.app',version:'1.3.13',versionCode:17,sha256:'a'.repeat(64),size:3182918,url:'https://release-center-production.up.railway.app/download/midan'};
test('map the approved center manifest into the already installed client contract',async()=>{
 const r=await centerOrPinned(fallback,async (u,o)=>{
  assert.equal(u,'https://release-center-production.up.railway.app/api/releases/midan');
  assert.equal(o.redirect,'error');
  return Response.json(sample);
 });
 assert.equal(r.versionCode,17);
 assert.equal(r.packageName,sample.package);
 assert.equal(r.apkUrl,sample.url);
 assert.equal(r.sha256,sample.sha256);
 assert.equal(r.bytes,sample.size);
 assert.equal(r.automaticIngestionVerified,false);
});
test('reject stale, wrong, malformed or unapproved release',()=>{
 for(const patch of [{versionCode:16},{versionCode:15},{versionCode:'17'},{versionCode:17.1},{package:'com.shamna.qa'},{app:'shamna'},{url:sample.url+'?x=1'},{url:'http://release-center-production.up.railway.app/download/midan'},{sha256:'bad'},{sha256:fallback.sha256},{size:0},{available:false},{version:'<bad>'}])
  assert.equal(compatibleMidanRelease({...sample,...patch},fallback),null,JSON.stringify(patch));
});
test('preserve the pinned production release if the center fails or has no newer approved release',async()=>{
 for(const responder of [async()=>{throw new Error('network');},async()=>Response.json({},503),async()=>new Response('x'.repeat(9000),{headers:{'content-type':'application/json'}}),async()=>Response.json({...sample,versionCode:16}),async()=>Response.json({...sample,versionCode:17,available:false})])
  assert.equal(await centerOrPinned(fallback,responder),fallback);
});
test('map the approved center manifest into the Hasibat transition client contract',async()=>{
 const {hasibatCenter,compatibleHasibatRelease}=await import('./center-compat.mjs');
 const h={...sample,app:'hasibat',package:'com.syrianlira.calculator',version:'1.8.26',versionCode:39,url:'https://release-center-production.up.railway.app/download/hasibat'};
 const r=await hasibatCenter(async u=>{assert.equal(u,'https://release-center-production.up.railway.app/api/releases/hasibat');return Response.json(h);});
 assert.equal(r.apkSha256,h.sha256);assert.equal(r.apkSize,h.size);assert.equal(r.apkUrl,h.url);assert.equal(r.requiresUninstall,false);
 for(const patch of [{versionCode:38},{package:'com.shamna.qa'},{url:h.url+'?x=1'},{available:false},{sha256:'bad'}])assert.equal(compatibleHasibatRelease({...h,...patch}),null);
});
