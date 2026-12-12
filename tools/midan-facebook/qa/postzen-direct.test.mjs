import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uploadPostZen,submitPostZen,reconcilePostZen,postZenReceipt,probePostZen,POSTZEN_ACCOUNT} from '../postzen-delivery.mjs';
import {providerBudget,quotaProvider} from '../quota-policy.mjs';
const env={POSTZEN_API_KEY:'fixture-only'};
const id='m1725cxtfx2bpe7qfxsyw7vnw18ky3k3';
const attempt='e6f4a8f3-6eb1-4d15-9c55-3c154d04316b';
const media='https://media.postzen.dev/users/fixture/media/a/midan.jpg';
const put='https://postzen-media.ee203b2a7d321a85194930c88a2517da.r2.cloudflarestorage.com/users/a?signature=fixture';
const external='https://www.facebook.com/1343527822187968_122119734639543143';
const fixture=(status='published',url=external)=>({post:{_id:id,status,platforms:[{platform:'facebook',accountId:{_id:POSTZEN_ACCOUNT},status,platformPostUrl:url}]}});
const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const job={confirmed:true,text:'Fixture only'};
test('private media upload uses provider storage without forwarding bearer key',async()=>{
 let calls=0;
 const result=await uploadPostZen({blob:new Blob(['fixture'],{type:'image/jpeg'})},env,async(u,i)=>{
  calls++;
  if(u.endsWith('/media/presign')){assert.equal(i.headers.Authorization,'Bearer fixture-only');assert.equal(JSON.parse(i.body).profileId,'m57cn6dg5cwbypp6rsp8a77qr18kyqg0');return json({uploadUrl:put,publicUrl:media})}
  assert.equal(u,put);assert.equal(i.method,'PUT');assert.equal(i.headers.Authorization,undefined);return new Response(null,{status:200});
 });assert.equal(result,media);assert.equal(calls,2);
});
test('untrusted presigned destination is blocked',async()=>assert.rejects(()=>uploadPostZen({blob:new Blob(['x'],{type:'image/png'})},env,async()=>json({uploadUrl:'https://example.com',publicUrl:media})),e=>e.kind==='invalid_url'));
test('submit uses unique key, all images, and exactly the intended account',async()=>{
 const p=await submitPostZen(job,[media,media+'2'],env,attempt,async(u,i)=>{assert.equal(u,'https://api.postzen.dev/v1/posts');assert.equal(i.headers['x-request-id'],attempt);const b=JSON.parse(i.body);assert.deepEqual(b.mediaItems,[{url:media},{url:media+'2'}]);assert.deepEqual(b.platforms,[{platform:'facebook',accountId:POSTZEN_ACCOUNT}]);assert.equal(b.publishNow,true);return json(fixture())});assert.equal(p.state,'published');assert.equal(p.externalUrl,external);
});
test('idempotent replay receipt is accepted',()=>assert.equal(postZenReceipt({existingPost:fixture().post}).state,'published'));
test('publishing is not considered delivered',()=>assert.equal(postZenReceipt(fixture('publishing',null)).state,'submitted'));
test('published state without external URL remains unconfirmed',()=>assert.equal(postZenReceipt(fixture('published',null)).state,'submitted'));
test('wrong Facebook page rejected',()=>assert.throws(()=>postZenReceipt(fixture('published','https://www.facebook.com/123_456')),e=>e.kind==='unknown'));
test('provider account mismatch rejected',()=>{const p=fixture();p.post.platforms[0].accountId='wrong';assert.throws(()=>postZenReceipt(p),e=>e.kind==='unknown')});
test('timeout yields unknown; no automatic replay',async()=>assert.rejects(()=>submitPostZen(job,[media],env,attempt,async()=>{throw Error('timeout')}),e=>e.kind==='unknown'));
test('monthly quota and throttle are classified',async()=>{await assert.rejects(()=>submitPostZen(job,[media],env,attempt,async()=>json({},402)),e=>e.kind==='provider_quota');await assert.rejects(()=>submitPostZen(job,[media],env,attempt,async()=>json({},429)),e=>e.kind==='rate_limited')});
test('reconciliation is read-only',async()=>assert.equal((await reconcilePostZen(id,env,async(u,i)=>{assert.equal(i.method,'GET');assert.ok(u.endsWith('/posts/'+id));return json(fixture())})).state,'published'));
test('credential probe requires exact active account and profile',async()=>{const account={_id:POSTZEN_ACCOUNT,platform:'facebook',status:'connected',isActive:true,profileId:{_id:'m57cn6dg5cwbypp6rsp8a77qr18kyqg0'}};assert.equal(await probePostZen(env,async()=>json({accounts:[account]})),true);assert.equal(await probePostZen(env,async()=>json({accounts:[{...account,isActive:false}]})),false);await assert.rejects(()=>probePostZen({},async()=>json({accounts:[]})),e=>e.kind==='unconfigured')});
const u={daily:20,page_hour:3,page_cooling:false,postzen_cooling:false,postzen_month:19,woop_day:0,buffer_daily:0,buffer:0};
const a={postzen:true,woop:true,buffer:true,zernio:true};
test('PostZen only for first submissions, not uncertain retries',()=>{const b=providerBudget(u,250,a);assert.equal(quotaProvider('woop',b,false,true),'postzen');assert.equal(quotaProvider('woop',b,false,false),'woop')});
test('monthly and hourly caps block PostZen',()=>{for(const x of [{postzen_month:20},{page_hour:25},{page_cooling:true},{postzen_cooling:true}])assert.equal(providerBudget({...u,...x},250,a).postzen,false)});
test('PostZen cannot bypass primary page cap',()=>assert.equal(providerBudget({...u,daily:250},250,{...a,zernioPrimary:true}).postzen,false));
test('legacy routing unchanged without explicit enablement',()=>{const b=providerBudget(u,250,{woop:true,buffer:true});assert.equal(Object.hasOwn(b,'postzen'),false);assert.equal(quotaProvider('woop',b,false,true),'woop')});
