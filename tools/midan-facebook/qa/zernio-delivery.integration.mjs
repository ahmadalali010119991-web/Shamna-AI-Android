import assert from 'node:assert/strict';
import {uploadZernio,submitZernio,reconcileZernio,zernioReceipt,ZERNIO_ACCOUNT} from '../zernio-delivery.mjs';
const id='65f1c0a9e2b5af0012ab34cd';
const env={ZERNIO_API_KEY:'test-not-real'};
const attempt='1c56a7e2-bd82-4a99-a8b9-cc4aadd1157d';
const imageUrl='https://media.zernio.com/temp/midan.png';
const post=(status='published',url='https://www.facebook.com/1343527822187968/posts/123')=>({post:{_id:id,status,platforms:[{platform:'facebook',accountId:ZERNIO_ACCOUNT,status,platformPostUrl:url}]}});
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers});
const job={confirmed:true,text:'Test fixture; never published'};
let calls=0;
const fetcher=async(url,init)=>{
 calls++;
 if(url.endsWith('/media/presign')){assert.equal(init.headers.Authorization,'Bearer test-not-real');return json({uploadUrl:'https://bucket.r2.cloudflarestorage.com/temp/a?sig=fixture',publicUrl:imageUrl})}
 if(url.includes('r2.cloudflarestorage.com')){assert.equal(init.method,'PUT');assert.equal(init.headers.Authorization,undefined);return new Response(null,{status:200})}
 if(url.endsWith('/posts')){assert.equal(init.headers['x-request-id'],attempt);assert.equal(init.headers['Idempotency-Key'],attempt);const data=JSON.parse(init.body);assert.equal(data.platforms[0].accountId,ZERNIO_ACCOUNT);assert.equal(data.mediaItems[0].url,imageUrl);return json(post(),201)}
 if(url.endsWith('/posts/'+id))return json(post());
 throw Error('Unexpected fixture request');
};
assert.equal(await uploadZernio({blob:new Blob(['fixture'],{type:'image/png'})},env,fetcher),imageUrl);
assert.equal((await submitZernio(job,[imageUrl],env,attempt,fetcher)).state,'published');
assert.equal((await reconcileZernio(id,env,fetcher)).state,'published');
assert.equal(calls,4);
assert.equal(zernioReceipt(post('published',null)).state,'submitted');
assert.equal(zernioReceipt(post('failed',null)).state,'failed');
await assert.rejects(()=>submitZernio(job,[imageUrl],env,attempt,async()=>json({},429,{'Retry-After':'90'})),e=>e.kind==='rate_limited'&&e.retryAfter===90);
await assert.rejects(()=>submitZernio(job,[imageUrl],env,attempt,async()=>{throw Error('timeout')}),e=>e.kind==='unknown');
await assert.rejects(()=>submitZernio(job,['https://evil.example/file'],env,attempt,fetcher),e=>e.kind==='invalid_url');
await assert.rejects(()=>submitZernio(job,[imageUrl],{},attempt,fetcher),e=>e.kind==='unconfigured');
assert.throws(()=>zernioReceipt(post('published','https://evil.example/post')),e=>e.kind==='invalid_url');
console.log('Zernio adapter fixture checks passed; no live posts');
