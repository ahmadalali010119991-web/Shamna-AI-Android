import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recoverMissing} from './missing-video-recovery.mjs';
const src=readFileSync(new URL('./facebook-publisher.mjs',import.meta.url),'utf8');
const policy=src.slice(src.indexOf("const limited=e?.kind==='rate_limited';"),src.indexOf(';return}',src.indexOf("const limited=e?.kind==='rate_limited';")));
assert(policy.includes("video_upload_")&&!policy.includes('fetch('));
const run=new Function('e','r','uploading','retry','return (async()=>{'+policy+'})()');
for(const [kind,n,phase,expected,m] of [['rate_limited',1,true,'media_rate_limited',120],['temporary',4,true,'video_upload_temporary',5],['rejected',6,true,'video_upload_rejected',20],['unknown',12,false,'video_read_retry',45]]){
 let got;await run({kind,retryAfter:7200},{studioAttempts:n},phase,(...a)=>got=a);assert.deepEqual(got,[expected,m]);
}
const date='2026-12-13T13:00:00Z',url='https://cdn1.telegram-cdn.org/video.mp4';
let current={channel:'alkhabour',mid:123,publishedAt:date,expectedCount:1},saved,calls=[];
const sql={unsafe:async(q,args)=>{if(!args)return [{item:current}];saved=JSON.parse(args[1]);return [{state:'done'}]}};
globalThis.fetch=async path=>{calls.push(path);return new Response('test',{headers:{'content-type':'text/html'}})};
let channel='alkhabour',time=date;
globalThis.HTMLRewriter=class{
 h=[];on(k,v){this.h.push(v);return this}
 transform(r){const [root,tm,video]=this.h;
 root.element({getAttribute:()=>channel+'/123',onEndTag(){}});
 tm.element({getAttribute:()=>time});
 for(const u of ['https://evil.example/a.mp4',url+'.jpg',...(calls.at(-1).includes('single=1')?[url]:[])])video.element({getAttribute:k=>k==='data-video-src'?u:null});
 return r}
};
await recoverMissing(sql);assert.deepEqual(saved,[url]);assert.equal(calls.length,4);
channel='other';await recoverMissing(sql);assert.deepEqual(saved,[]);
channel='alkhabour';time='2025-01-01';await recoverMissing(sql);assert.deepEqual(saved,[]);
time=date;current.expectedCount=2;await recoverMissing(sql);assert.deepEqual(saved,[]);
console.log('video retry + exact post / date / host / count guards OK');
