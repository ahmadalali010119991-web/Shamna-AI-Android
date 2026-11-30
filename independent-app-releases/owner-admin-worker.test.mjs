import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{ReleaseCoordinator} from './owner-admin-worker.mjs';
const HOST='https://midan-release-admin.midan-khabar.workers.dev', PIN='079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c';
const enc=new TextEncoder(),hex=b=>Buffer.from(b).toString('hex'),hash=async b=>hex(await crypto.subtle.digest('SHA-256',b));
class Storage{
 constructor(){this.m=new Map();this.alarm=null;}
 async get(k){return this.m.get(k);}
 async put(k,v){if(typeof k==='string')this.m.set(k,v);else for(const [a,b] of Object.entries(k))this.m.set(a,b);}
 async delete(k){return this.m.delete(k);}
 async transaction(fn){const snapshot=new Map(this.m),alarm=this.alarm;try{return await fn(this);}catch(e){this.m=snapshot;this.alarm=alarm;throw e;}}
 async list({prefix}){return new Map([...this.m].filter(([k])=>k.startsWith(prefix)));}
 async getAlarm(){return this.alarm;}
 async setAlarm(t){if(this.failAlarm)throw Error('test_alarm_failure');this.alarm=t;}
}
function fake(){
 const s=new Storage(),kv=new Map();let sends=0,mode='ok';
 const env={PUBLIC_RELEASES_READY:'true',RELEASE_FILES:{async put(k,v){kv.set(k,v instanceof Uint8Array?v.slice().buffer:v);},async get(k){return kv.get(k);}},
 PUBLISHER:{async fetch(req){
 const u=new URL(req.url);
 if(u.pathname.endsWith('/telegram')){sends++;return Response.json({state:'published',messageId:9999});}
 const b=await req.arrayBuffer();
 return Response.json({signatureVerified:true,sha256:await hash(b),bytes:b.byteLength,certificateSha256:mode==='badpin'?'f'.repeat(64):PIN,versionCode:mode==='old'?15:17,versionName:'1.3.13',packageName:mode==='wrong'?'com.shamna.ai':'com.midanalkhabar.app'});
 }}};
 const coordinator=new ReleaseCoordinator({storage:s},env);
 return {coordinator,s,env,get sends(){return sends;},setMode(x){mode=x;}};
}
const apk=new Uint8Array(1024);apk.set([80,75,3,4]);
async function login(f){
 const password='test-only-password',salt=crypto.getRandomValues(new Uint8Array(32)),key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 f.env.PASSWORD_RECORD=JSON.stringify({salt:hex(salt),hash:hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},key,256))});
 const r=await f.coordinator.fetch(new Request(HOST+'/login',{method:'POST',headers:{origin:HOST,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password})}));
 assert.equal(r.status,303);const c=r.headers.get('set-cookie');assert.match(c,/Secure; HttpOnly; SameSite=Strict/);return c.split(';')[0];
}
function upload(f,cookie,origin=HOST,app='midan'){return f.coordinator.fetch(new Request(HOST+'/api/upload/'+app,{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:apk}));}
async function seed(f){await f.s.put('current/midan',{versionCode:16,versionName:'1.3.12',sha256:'b'.repeat(64),certificateSha256:PIN,packageName:'com.midanalkhabar.app'});}
test('anonymous cannot access dashboard, upload or internal route',async()=>{const f=fake();const root=await f.coordinator.fetch(new Request(HOST));assert.doesNotMatch(await root.text(),/data-app=/);assert.equal((await f.coordinator.fetch(new Request(HOST+'/api/status'))).status,401);assert.equal((await upload(f,'' )).status,401);assert.equal((await worker.fetch(new Request(HOST+'/internal/current/midan'),{})).status,404);});
test('session login and CSRF rejection',async()=>{const f=fake(),c=await login(f);assert.equal((await f.coordinator.fetch(new Request(HOST+'/api/status',{headers:{cookie:c}}))).status,200);assert.equal((await upload(f,c,'https://evil.invalid')).status,403);const out=await f.coordinator.fetch(new Request(HOST+'/logout',{method:'POST',headers:{origin:HOST,cookie:c}}));assert.equal(out.status,303);assert.equal((await upload(f,c)).status,401);});
test('wrong package, signer and older version cannot promote',async()=>{const f=fake(),c=await login(f);await seed(f);for(const [mode,code,status] of [['wrong','package_mismatch',422],['badpin','signer_mismatch',422],['old','not_newer',409]]){f.setMode(mode);const r=await upload(f,c);assert.equal(r.status,status);assert.equal((await r.json()).error,code);assert.equal((await f.s.get('current/midan')).versionCode,16);}assert.equal(f.sends,0);assert.equal(f.s.alarm,null);});
test('verified upload is promoted, repeated upload idempotent and Telegram alarm sends once',async()=>{const f=fake(),c=await login(f);await seed(f);const r=await upload(f,c);assert.equal(r.status,200);const v=(await r.json()).release;assert.equal(v.versionCode,17);assert.equal(v.sha256,await hash(apk));assert.ok(f.s.alarm);assert.equal(f.sends,0);const repeat=await upload(f,c);assert.equal((await repeat.json()).duplicate,true);await f.coordinator.alarm();await f.coordinator.alarm();assert.equal(f.sends,1);const j=await f.s.get('telegram/midan/'+v.sha256);assert.equal(j.state,'published');});
test('wrong password and repeated attempts rejected',async()=>{const f=fake();await login(f);for(let n=0;n<6;n++){const r=await f.coordinator.fetch(new Request(HOST+'/login',{method:'POST',headers:{origin:HOST,'content-type':'application/x-www-form-urlencoded','cf-connecting-ip':'192.0.2.1'},body:new URLSearchParams({password:'wrong'})}));assert.equal(r.status,n<5?401:429);}});

test('unverified public delivery prevents upload, approval and Telegram',async()=>{const f=fake(),c=await login(f);await seed(f);delete f.env.PUBLIC_RELEASES_READY;const r=await upload(f,c);assert.equal(r.status,503);assert.equal((await r.json()).error,'publication_not_ready');assert.equal((await f.s.get('current/midan')).versionCode,16);assert.equal(f.sends,0);assert.equal(f.s.alarm,null);});
test('unset password fails closed and cannot issue a session',async()=>{const f=fake();const r=await f.coordinator.fetch(new Request(HOST+'/login',{method:'POST',headers:{origin:HOST,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password:'test-only-password'})}));assert.equal(r.status,401);assert.equal(r.headers.get('set-cookie'),null);});
test('expired session cannot view or publish',async()=>{const f=fake(),c=await login(f);for(const k of f.s.m.keys())if(k.startsWith('session/'))await f.s.put(k,Date.now()-1);assert.equal((await f.coordinator.fetch(new Request(HOST+'/api/status',{headers:{cookie:c}}))).status,401);assert.equal((await upload(f,c)).status,401);});

test('unresolved production identity cannot be initialized from an arbitrary APK',async()=>{const f=fake();for(const app of ['shamna','dallalna']){await assert.rejects(f.coordinator.baseline(app),/baseline_unavailable/);assert.equal(await f.s.get('current/'+app),undefined);assert.equal(f.sends,0);assert.equal(f.s.alarm,null);}});
test('wrong bytes cannot initialize the Hasibat trusted reference',async()=>{const f=fake();const key='apk/hasibat/39/c5808ce7776f00ac83663ca923d374eed9594f39d4a63ba2bbc848f708182f44';await f.env.RELEASE_FILES.put(key,new Uint8Array(11980513));await assert.rejects(f.coordinator.baseline('hasibat'),/baseline_unavailable/);assert.equal(await f.s.get('current/hasibat'),undefined);assert.equal(f.sends,0);assert.equal(f.s.alarm,null);});

function register(f,cookie,origin=HOST,app='midan'){return f.coordinator.fetch(new Request(HOST+'/api/reference/'+app,{method:'POST',headers:{origin,cookie,'content-type':'application/octet-stream'},body:apk}));}
test('owner can register a signed reference while publication is disabled; nothing is published',async()=>{const f=fake(),c=await login(f);delete f.env.PUBLIC_RELEASES_READY;const r=await register(f,c);assert.equal(r.status,200);const v=await r.json();assert.equal(v.published,false);assert.equal(v.reference.versionCode,17);assert.equal((await f.coordinator.baseline('midan')).sha256,v.reference.sha256);assert.equal(await f.s.get('current/midan'),undefined);assert.equal(f.sends,0);assert.equal(f.s.alarm,null);});
test('reference upload requires a valid session, same origin and matching pinned signature',async()=>{const f=fake(),c=await login(f);assert.equal((await register(f,'')).status,401);assert.equal((await register(f,c,'https://evil.invalid')).status,403);f.setMode('wrong');assert.equal((await register(f,c)).status,422);f.setMode('badpin');assert.equal((await register(f,c)).status,422);assert.equal(await f.s.get('owner-reference/midan'),undefined);});
test('unknown certificate cannot be enrolled by uploaded APK alone',async()=>{const f=fake(),c=await login(f);const r=await register(f,c,HOST,'dallalna');assert.equal(r.status,409);assert.equal((await r.json()).error,'trusted_signer_required');assert.equal(await f.s.get('owner-reference/dallalna'),undefined);});
test('reference registration cannot change an approved release',async()=>{const f=fake(),c=await login(f);await seed(f);assert.equal((await register(f,c)).status,409);assert.equal((await f.s.get('current/midan')).versionCode,16);assert.equal(f.sends,0);});
test('registered reference version cannot be downgraded or republished as a new update',async()=>{const f=fake(),c=await login(f);assert.equal((await register(f,c)).status,200);f.setMode('old');assert.equal((await register(f,c)).status,409);f.setMode('ok');assert.equal((await upload(f,c)).status,409);assert.equal(await f.s.get('current/midan'),undefined);assert.equal(f.sends,0);});

test('publication pause prevents scheduled and manual Telegram sends',async()=>{const f=fake(),c=await login(f);await seed(f);const release=(await (await upload(f,c)).json()).release;const key='telegram/midan/'+release.sha256;delete f.env.PUBLIC_RELEASES_READY;await f.coordinator.alarm();assert.equal(f.sends,0);assert.equal((await f.s.get(key)).state,'pending');await f.s.put(key,{...(await f.s.get(key)),state:'rejected'});const r=await f.coordinator.fetch(new Request(HOST+'/api/retry/midan',{method:'POST',headers:{origin:HOST,cookie:c}}));assert.equal(r.status,503);assert.equal((await f.s.get(key)).state,'rejected');assert.equal(f.sends,0);});

test('paused jobs retain a wakeup, resume without duplicate sends and idle jobs do not poll',async()=>{const f=fake();delete f.env.PUBLIC_RELEASES_READY;await f.coordinator.alarm();assert.equal(f.s.alarm,null);const c=await login(f);await seed(f);f.env.PUBLIC_RELEASES_READY='true';const release=(await (await upload(f,c)).json()).release;const key='telegram/midan/'+release.sha256;delete f.env.PUBLIC_RELEASES_READY;f.s.alarm=null;const before=Date.now();await f.coordinator.alarm();assert.ok(f.s.alarm>=before+900000);assert.equal(f.sends,0);assert.equal((await f.s.get(key)).state,'pending');f.env.PUBLIC_RELEASES_READY='true';f.s.alarm=null;await f.coordinator.alarm();f.s.alarm=null;await f.coordinator.alarm();assert.equal(f.sends,1);assert.equal((await f.s.get(key)).state,'published');delete f.env.PUBLIC_RELEASES_READY;f.s.alarm=null;await f.coordinator.alarm();assert.equal(f.s.alarm,null);});

test('failed alarm registration rolls back release state and allows safe retry',async()=>{const f=fake(),c=await login(f);await seed(f);f.s.failAlarm=true;assert.equal((await upload(f,c)).status,503);assert.equal((await f.s.get('current/midan')).versionCode,16);assert.equal((await f.s.list({prefix:'telegram/'})).size,0);f.s.failAlarm=false;const r=await upload(f,c);assert.equal(r.status,200);assert.equal((await f.s.get('current/midan')).versionCode,17);assert.ok(f.s.alarm);});
test('scheduling preserves the earliest deadline and duplicate upload repairs a missing alarm',async()=>{const f=fake(),c=await login(f);await seed(f);const early=Date.now()-1;await f.s.setAlarm(early);assert.equal((await upload(f,c)).status,200);assert.equal(f.s.alarm,early);f.s.alarm=null;assert.equal((await (await upload(f,c)).json()).duplicate,true);assert.ok(f.s.alarm);assert.equal(f.sends,0);});

test('temporary storage outage rearms the alarm without sending and recovery preserves uncertainty',async()=>{const f=fake();const list=f.s.list.bind(f.s);f.s.list=async()=>{throw Error('test_temporary_outage')};const before=Date.now();await f.coordinator.alarm();assert.ok(f.s.alarm>=before+60000);assert.equal(f.sends,0);f.s.list=list;f.s.alarm=null;await f.s.put('telegram/midan/interrupted',{state:'sending'});await f.coordinator.alarm();assert.equal((await f.s.get('telegram/midan/interrupted')).state,'uncertain');assert.equal(f.sends,0);assert.equal(f.s.alarm,null);});
test('unavailable alarm storage propagates failure for platform retry',async()=>{const f=fake();f.s.list=async()=>{throw Error('test_temporary_outage')};f.s.failAlarm=true;await assert.rejects(f.coordinator.alarm(),/test_alarm_failure/);assert.equal(f.sends,0);});
