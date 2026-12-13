import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const s=readFileSync('worker.mjs','utf8');
const section=s.slice(s.indexOf('async function regionalImage'),s.indexOf('async function warmRegional'));
function setup(n,source='alkhabour',provider='zernio'){
 const urls=Array.from({length:n},(_,i)=>'https://cdn1.telesco.pe/file/'+'a'.repeat(35)+i+'.jpg');
 const job={images:urls.map((_,i)=>'private'+i),studioTitle:'عنوان',text:'نص معتمد',expectedCount:n};
 const r={messageId:101,job,provider,regional:{source,urls,title:job.studioTitle}};
 const seen=[],store=new Map(),calls=[];
 const env={STUDIO_CACHE:{get:k=>store.get(k)&&JSON.parse(store.get(k)),put:(k,v)=>store.set(k,v)},RATES_MEDIA:{fetch:async req=>{
 const {url}=await req.json();calls.push(url);
 const a=new Uint8Array(1200);a.set([255,216,urls.indexOf(url)]);a.set([255,217],1198);
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',a)).toString('hex');
 return new Response(a,{headers:{'content-type':'image/jpeg','x-card-engine':'regional-photo-v1','x-card-sha256':hash}})}}};
 const run=(fallback=()=>{throw Error('down')})=>new Function('uploadProviderImage','renderStudioCard','DeliveryError',section+';return regionalMedia')(async img=>{seen.push(img.sha256);return String(seen.length).padStart(24,'0')},fallback,Error)(r,env);
 return {r,seen,calls,run,env,urls};
}
for(const [name,n] of [['alkhabour',7],['nahermedia',4],['euphrats-post',1],['alkhabour',10]])test(name+' '+n,async()=>{const x=setup(n,name);assert.equal((await x.run()).length,n);assert.deepEqual(x.calls,x.urls);assert.equal(new Set(x.seen).size,n);assert.equal(x.r.job.text,'نص معتمد')});
test('outage no original',async()=>{let x=setup(3);x.env.RATES_MEDIA.fetch=()=>{throw Error('down')};await assert.rejects(x.run(),/media_failed/);assert.equal(x.seen.length,0)});
test('cached text only once',async()=>{let x=setup(4);x.env.RATES_MEDIA.fetch=()=>new Response(null,{status:503});let ids=await x.run(job=>{assert.equal(job.text,'عنوان');assert.deepEqual(job.images,[]);return {sha256:'f'.repeat(64)}});assert.equal(ids.length,1);assert.equal(x.r.job.expectedCount,1);assert.equal(x.r.job.text,'نص معتمد')});
test('reject corrupt response',async()=>{let x=setup(1);x.env.RATES_MEDIA.fetch=()=>new Response(new Uint8Array(1500),{headers:{'content-type':'image/jpeg','x-card-engine':'regional-photo-v1','x-card-sha256':'a'.repeat(64)}});await assert.rejects(x.run(),/media_failed/);assert.equal(x.seen.length,0)});
test('Publer progress',async()=>{let x=setup(30,'alkhabour','publer');for(let i=0;i<9;i++)await assert.rejects(x.run(),/media_continue/);assert.equal((await x.run()).length,30);assert.equal(x.seen.length,30)});
test('unrelated jobs unchanged',()=>assert(s.includes('ids=r.regional?await regionalMedia(r,env):r.studio?await prepareStudioMedia(r.job,r.provider,env):await prepareMedia(')));
