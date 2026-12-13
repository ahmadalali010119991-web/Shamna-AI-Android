import {stage,reader,CAP,PART} from './regional-parts.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
globalThis.FixedLengthStream=class extends TransformStream {constructor(length){let n=0;super({transform(a,c){n+=a.length;c.enqueue(a)},flush(){assert.equal(n,length)}})}};
const hash=x=>createHash('sha256').update(x).digest('hex');
const data=new Map(),kv={put:async(k,v)=>data.set(k,typeof v==='string'?v:v.slice().buffer),get:async(k,t)=>t==='json'?JSON.parse(data.get(k)||null):data.get(k)};
const input=readFileSync(process.argv[2]);
const body=(len=input.length)=>new Response(new ReadableStream({start(c){let i=0;for(let n of [1,5,3,7,PART,37]){c.enqueue(input.subarray(i,i+n));i+=n}c.enqueue(input.subarray(i));c.close()}}),{headers:{'Content-Type':'video/mp4','Content-Length':String(len)}});
for(const n of [input.length,0]){
 const m=await stage(body(n),kv);assert.equal(m.sha256,hash(input));
 const src={bytes:m.size,sha256:m.sha256};
 const r=await reader(kv,src);
 assert.equal(hash(Buffer.from(await new Response(r.stream()).arrayBuffer())),m.sha256);
 await assert.rejects(reader(kv,{...src,bytes:m.size-1}));
 const token=JSON.parse(data.get('regional-manifest-v2:'+m.sha256)).token;
 const key='regional-part-v2:'+token+':0';
 new Uint8Array(data.get(key))[0]^=1;
 await assert.rejects(new Response(r.stream()).arrayBuffer());
 data.delete(key);await assert.rejects(new Response(r.stream()).arrayBuffer());
}
await assert.rejects(stage(body(CAP+1),kv),/size_limit/);
await assert.rejects(stage(body(input.length+1),kv),/incomplete_file/);
console.log('stream + digest + truncation + missing + corruption + bounds OK',input.length);