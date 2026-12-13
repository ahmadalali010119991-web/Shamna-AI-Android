import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const w=readFileSync(new URL('./facebook/worker.mjs',import.meta.url),'utf8');
const buf=new Uint8Array(1300);buf.set([255,216]);buf.set([255,217],1298);
const sha=Buffer.from(await crypto.subtle.digest('SHA-256',buf)).toString('hex');
const url='https://midan-archive.midan-khabar.workers.dev/media/final-cards/'+sha+'.jpg';
const job={kind:'news',mediaRightsVerified:true,images:[url,url]};
const fn=new Function('archiveMediaFetcher',w.slice(w.indexOf('async function confirmedGalleryImage'),w.indexOf('async function regionalMedia'))+';return confirmedGalleryImage')(
env=>async()=>new Response(buf,{headers:{'content-length':String(env.size||1300),'content-type':env.mime||'image/jpeg'}}));
assert.equal((await fn(job,1,{})).sha256,sha);
for(const env of [{size:1000},{size:2000},{mime:'image/png'}])assert.equal(await fn(job,1,env),null);
for(const patch of [{mediaRightsVerified:false},{images:[url]},{images:[url,'https://example.org/']}])assert.equal(await fn({...job,...patch},1,{}),null);
buf[44]=1;assert.equal(await fn(job,1,{}),null);
console.log('8 album fallback checks passed');