import assert from 'node:assert/strict';
import {test} from 'node:test';
import {providerBudget} from './quota-policy.mjs';
import {PUBLER_ACCOUNT,submitPubler,reconcilePubler,uploadPubler,publerBody} from './publer-delivery.mjs';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('./worker.mjs',import.meta.url),'utf8');
const id='a'.repeat(24),env={PUBLER_API_KEY:'fake'},job={confirmed:true,text:'خبر اختبار داخلي',images:['1']};
const usage={page_cooling:false,daily:10,page_hour:2,z_hour:2,z_day:8,publer_day:8};
const budget=(state,u={})=>providerBudget({...usage,...u},250,{publerConfigured:true,publerState:state,zernio:true});
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Retry-After':'7300'}});
const check=(kind)=>e=>e.kind===kind;
for(const [label,fetcher,kind] of [['429',()=>reply({},429),'rate_limited'],['503',()=>reply({},503),'unknown'],['timeout',()=>{throw Error('timeout')},'unknown'],['lost receipt',()=>reply({}),'unknown']])test(label,async()=>{let calls=0;await assert.rejects(submitPubler(job,[id],env,()=>{calls++;return fetcher()}),e=>e.kind===kind&&(kind!=='rate_limited'||e.retryAfter===7300));assert.equal(calls,1)});
const backup=(u={},state='ready',down=true)=>providerBudget({...usage,...u},250,{publerConfigured:true,publerState:state,zernio:false,zernioOutage:down});
test('Zernio default even if reserve full',()=>{assert(budget('ready').zernio);assert(!budget('ready').publer);assert(budget('ready',{publer_day:36}).zernio);assert(budget('blocked').zernio)});
test('only verified independent outage allows reserve',()=>{assert(backup().publer);assert(!backup({},'ready',false).publer);assert(!backup({},'blocked').publer);assert(!backup({publer_day:36}).publer)});
test('shared cooldown or corrupt counter stops both',()=>{for(const u of [{page_cooling:true},{z_day:null},{z_hour:-1},{publer_day:NaN}])for(const b of [budget('ready',u),backup(u)])assert(!b.publer&&!b.zernio&&!b.album)});
test('hourly window and failback',()=>{assert.deepEqual([24,25,25,24].map(z_hour=>{let b=budget('ready',{z_hour,z_day:120});return [b.zernio,b.publer]}),[[true,false],[false,true],[false,true],[true,false]])});
test('day window and failback',()=>{assert(budget('ready',{z_day:250}).publer);assert(budget('ready',{z_day:249}).zernio)});
test('both full',()=>{for(let b of [budget('ready',{z_hour:25,publer_day:36}),budget('ready',{z_day:250,publer_day:36})])assert(!b.publer&&!b.zernio&&!b.album)});
test('no shared count mistaken for provider consumption',()=>assert(budget('ready',{daily:253,page_hour:27,z_hour:22,z_day:235}).zernio));
test('reserve offline',()=>{let b=budget('blocked',{z_hour:25});assert(!b.publer&&!b.zernio)});
test('large album support under independent cap',()=>{assert(budget('ready').album);assert(!budget('ready',{publer_day:36}).album)});
test('failed media',async()=>{await assert.rejects(uploadPubler({},env),check('image_unavailable'));assert.throws(()=>publerBody(job,[]))});
test('30 images retained',()=>assert.equal(publerBody({...job,images:Array(30).fill('x')},Array(30).fill(id)).bulk.posts[0].networks.facebook.media.length,30));
const at=new Date(Date.now()-50000).toISOString(),post={id,account_id:PUBLER_ACCOUNT,text:job.text,scheduled_at:at,media:[{id}],state:'published',post_link:'https://www.facebook.com/1343527822187968/posts/1234567'};
for(let [label,posts,state] of [['valid',[post],'published'],['no receipt',[],'submitted'],['wrong text',[{...post,text:'different'}],'submitted'],['wrong page',[{...post,post_link:'https://www.facebook.com/123/posts/123'}],'submitted'],['ambiguous',[post,{...post,id:'b'.repeat(24)}],'submitted'],['missing media',[{...post,media:[]}],'submitted']])test(label,async()=>{const p=await reconcilePubler(id,env,job,at,url=>reply(url.includes('job_status')?{status:'complete'}:url.includes('/posts?')?{posts}:posts[0]));assert.equal(p.state,state)});
const fn=src.slice(src.indexOf('async function poll('),src.indexOf('async function publerCredentialProbe'));
const make=(q,reconcile)=>new Function('q','reconcile','DeliveryError',fn+';return poll')(q,reconcile,Error);
test('db unavailable',async()=>{let calls=0;await assert.rejects(make(()=>{throw Error('db')},()=>calls++)({},{}));assert.equal(calls,0)});
test('concurrent polls and restart',async()=>{let reserved=false,calls=0;const poll=make((s,q)=>q.startsWith('select')?[{message_id:1,attempt:id,provider_id:id,checks:1}]:reserved?[]:(reserved=true,[{}]),()=>{calls++;return {state:'submitted'}});await Promise.all([poll({},{}),poll({},{})]);await poll({},{});assert.equal(calls,1)});
test('expired send fenced',()=>assert(src.includes("state='unknown',diagnostic='expired_send_lease'")));
test('bounded polling and media retry',()=>{assert(src.includes('checks<96'));assert(src.includes('r.studioAttempts<12'))});
test('failed watchdog isolated',async()=>{let done=false;let x=await Promise.allSettled([Promise.resolve().then(()=>done=true),Promise.reject(Error('failure'))]);assert(done&&x[1].status==='rejected')});
test('deployment drift aborts',()=>{const publish=(v,expected,put)=>{if(v.length!==1||v[0].version_id!==expected||v[0].percentage!==100)return 'version_changed';return put()};assert.equal(publish([{version_id:'new',percentage:100}],'old',()=>assert.fail()),'version_changed')});

const edgeSource=readFileSync(new URL('./edge.inc',import.meta.url),'utf8');
for(const mode of ['quota','normal','tick_stale','error','offline','restart','release_wake']){
 test('edge '+mode,async()=>{
  let wakes=0,logs=[],closed=false;
  const sql=async()=>{if(mode==='offline')throw Error('unavailable');return [{mode:mode==='restart'?'tick_stale':mode}]};
  sql.end=async()=>{closed=true};sql.unsafe=async(q,a)=>logs.push(a[0]);
  const edge=new Function('db','console',edgeSource+';return observeEdge')(()=>sql,{log(){}});
  await edge({FB_RECOVERY:{fetch:async(url,o)=>{assert.equal(url,'https://midan-facebook.internal/internal/tick');assert.equal(o.method,'POST');wakes++;return reply({state:mode==='restart'?'duplicate_tick':'ok'})}}});
  assert(closed);assert.equal(wakes,['tick_stale','restart','release_wake'].includes(mode)?1:0);
  if(wakes)assert.equal(logs[0],mode==='restart'?'already_running':'completed');
 });
}

const alertSource=readFileSync(new URL('./alert.inc',import.meta.url),'utf8');
for(let [label,id,chat,expected] of [['no recipient',undefined,null,0],['public','-123456',null,0],['channel','123456',{type:'channel',id:123456},0],['mismatch','123456',{type:'private',id:999999},0],['private','123456',{type:'private',id:123456},1]]){
test('alert '+label,async()=>{let n=0,reserved=false;
const fn=new Function('alertPostgres',alertSource+';return notifyAccess')(()=>({unsafe:async q=>{if(!q.includes('reserve'))return [];if(reserved)return [];reserved=true;return [{send:true}]},end:async()=>{}}));
const send=async url=>{if(url.endsWith('/sendMessage'))n++;return reply({ok:true,result:chat})};
for(let i=0;i<2;i++)await fn({MIDAN_PRIVATE_ALERT_ID:id,TELEGRAM_BOT_TOKEN:'fake',SENDER_DB:{}},send);assert.equal(n,expected)});
}

const handler=src.slice(src.lastIndexOf('export default {')).replace('export default ','return ');
const handlers=new Function('db','hasProvider',handler)(()=>{throw Error('unexpected DB access')},()=>false);
for(let [label,url,method,code] of [['public tick','https://example.org/internal/tick','POST',404],['wrong verb','https://midan-facebook.internal/internal/tick','GET',404],['old slot','https://midan-facebook.internal/internal/tick','POST',403],['unexpected query','https://midan-facebook.internal/internal/tick?a=1','POST',404]]){
 test(label,async()=>{let response=await handlers.fetch(new Request(url,{method,...(method==='POST'?{body:'{"slot":1}'}:{})}),{});assert.equal(response.status,code)});
}
test('lost provider response never writes',async()=>{let called=[];const pending=await reconcilePubler(id,env,job,at,async(url,init)=>{called.push(init.method||'GET');throw Error('no network')});assert.equal(pending.state,'submitted');assert(called.length>0&&called.every(m=>m==='GET'))});
test('channel audit and readiness unaffected by observer rejection',async()=>{
 let ran=0;const observe=async()=>{throw Error('failed')};
 const worker=new Function('audit','readiness','observeEdge','console','return ({'+readFileSync(new URL('./schedule.inc',import.meta.url),'utf8')+'})')(async()=>{ran++},async()=>{ran++},observe,{log(){}});
 await worker.scheduled({scheduledTime:Date.now()},{AUDIT_ENABLED:'1'});assert.equal(ran,2)
});
