import test from 'node:test';
import assert from 'node:assert/strict';
import {managedManifest,managedDownload} from './managed-public.mjs';
const HOST='https://midan-app-releases.midan-khabar.workers.dev', PIN='079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c';
const bytes=new Uint8Array(1024);
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
const apkUrl=HOST+'/files/managed/midan/'+digest+'.apk';
const approved={app:'midan',status:'verified_owner_release',packageName:'com.midanalkhabar.app',certificateSha256:PIN,versionCode:17,versionName:'1.3.13',sha256:digest,bytes:1024,apkUrl,privateField:'must-not-leak'};
function env(v=approved,b=bytes.buffer){return {RELEASE_ADMIN:{async fetch(req){assert.match(req.url,/^https:\/\/release\.internal\/internal\/(current|file)\/midan/);return Response.json(v);}},RELEASE_FILES:{async get(key){assert.equal(key,'managed/apk/midan/'+digest);return b;}}};}
test('missing bindings leave legacy gateway untouched',async()=>{assert.equal(await managedManifest({},'midan'),null);assert.equal(await managedDownload(new Request(HOST+'/download/midan'),{}),null);assert.equal((await managedDownload(new Request(apkUrl),{})).status,404);});
test('approved manifest exposes only public fields',async()=>{const v=await managedManifest(env(),'midan');assert.equal(v.apkUrl,apkUrl);assert.equal(v.versionCode,17);assert.equal('privateField' in v,false);});
test('untrusted package, signer, downgrade and unpinned Dallalna fail closed',async()=>{for(const v of [{...approved,packageName:'wrong'},{...approved,certificateSha256:'0'.repeat(64)},{...approved,versionCode:15},{...approved,apkUrl:'https://example.invalid/a.apk'}])assert.equal(await managedManifest(env(v),'midan'),null);assert.equal(await managedManifest(env(),'dallalna'),null);});
test('immutable APK GET and HEAD verify exact bytes',async()=>{const r=await managedDownload(new Request(apkUrl),env());assert.equal(r.status,200);assert.equal(r.headers.get('content-length'),'1024');assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);const h=await managedDownload(new Request(apkUrl,{method:'HEAD'}),env());assert.equal(h.status,200);assert.equal(h.body,null);});
test('corrupt and missing objects never return an APK',async()=>{const bad=bytes.slice();bad[0]=1;for(const b of [null,bad.buffer,new Uint8Array(7).buffer])assert.equal((await managedDownload(new Request(apkUrl),env(approved,b))).status,503);});
test('wrong path, digest and untrusted approval cannot download',async()=>{assert.equal((await managedDownload(new Request(apkUrl+'?x=1'),env())).status,404);assert.equal((await managedDownload(new Request(HOST+'/files/managed/midan/'+'a'.repeat(64)+'.apk'),env())).status,404);assert.equal((await managedDownload(new Request(apkUrl),env({...approved,status:'pending'}))).status,404);});
