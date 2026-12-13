import {createHash} from 'node:crypto';
export const CAP=64*1024*1024, PART=8*1024*1024;
const hash=a=>createHash('sha256').update(a).digest('hex');
const path=(token,i)=>'regional-part-v2:'+token+':'+i;
const key=d=>'regional-manifest-v2:'+d;
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
// Streaming validation of ISO BMFF top-level boxes including extended sizes.
function inspector(){
 let end=0,n=0,open=false,boxes=0,ftyp=false,mdat=false,moov=false;
 const buf=new Uint8Array(16),v=new DataView(buf.buffer);
 return {read(a,offset){
  let pos=Math.max(offset,end);
  while(!open&&pos<offset+a.length){
   let target=n<8?8:16,count=Math.min(target-n,offset+a.length-pos);
   buf.set(a.subarray(pos-offset,pos-offset+count),n);pos+=count;n+=count;
   if(n<target)break;
   let size=v.getUint32(0);
   if(size===1&&n===8)continue;
   if(size===1)size=Number(v.getBigUint64(8));
   const type=String.fromCharCode(...buf.subarray(4,8));
   if(!size){open=true;size=CAP-end}
   if(size<n||end+size>CAP||++boxes>100000)throw Error('invalid_mp4');
   if(!end&&type==='ftyp'&&size>=16)ftyp=true;
   if(type==='moov'&&size>n)moov=true;
   if(type==='mdat'&&size>n)mdat=true;
   end+=size;n=0;pos=end;
  }
 },finish(total){if(n||(!open&&end!==total)||!ftyp||!moov||!mdat)throw Error('invalid_mp4')}}
}
export async function stage(response,kv){
 const len=Number(response.headers.get('content-length')||0);
 if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='video/mp4')throw Error('video_http');
 if(len>CAP){await response.body.cancel();throw Error('size_limit')}
 const token=crypto.randomUUID(),sha=createHash('sha256'),check=inspector(),parts=[];
 let block=new Uint8Array(PART),used=0,size=0;
 async function save(){
  const a=block.subarray(0,used);parts.push(hash(a));
  await kv.put(path(token,parts.length-1),a,{expirationTtl:22200});
  used=0;block=new Uint8Array(PART)
 }
 for await(const a of response.body){
  if(size+a.length>CAP)throw Error('size_limit');
  check.read(a,size);sha.update(a);size+=a.length;
  for(let i=0;i<a.length;){let m=Math.min(PART-used,a.length-i);block.set(a.subarray(i,i+m),used);used+=m;i+=m;if(used===PART)await save()}
 }
 if(size<64||len&&size!==len)throw Error('incomplete_file');
 check.finish(size);
 if(used)await save();
 const sha256=sha.digest('hex');
 await kv.put(key(sha256),JSON.stringify({token,parts,size,sha256}),{expirationTtl:21900});
 return {size,sha256}
}
export async function reader(kv,src){
 if(!hex(src.sha256)||!Number.isSafeInteger(src.bytes)||src.bytes>CAP||src.bytes<64)throw Error('size_limit');
 const m=await kv.get(key(src.sha256),'json');
 if(!m||m.sha256!==src.sha256||m.size!==src.bytes||!Array.isArray(m.parts)||m.parts.length!==Math.ceil(src.bytes/PART)||!m.parts.every(hex)||!/^[0-9a-f-]{36}$/.test(m.token))throw Error('invalid_manifest');
 return {size:m.size,sha256:m.sha256,stream(){
  const out=new FixedLengthStream(m.size),writer=out.writable.getWriter();
  (async()=>{const sha=createHash('sha256');
   for(const [i,d] of m.parts.entries()){
    const raw=await kv.get(path(m.token,i),'arrayBuffer');
    if(!raw||raw.byteLength!==Math.min(PART,m.size-i*PART))throw Error('missing_part');
    const a=new Uint8Array(raw);if(hash(a)!==d)throw Error('bad_part');
    sha.update(a);
    if(i===m.parts.length-1&&sha.digest('hex')!==m.sha256)throw Error('invalid_digest');
    await writer.write(a)
   }
   await writer.close()
  })().catch(e=>writer.abort(e).catch(()=>{}));
  return out.readable
 }}
}