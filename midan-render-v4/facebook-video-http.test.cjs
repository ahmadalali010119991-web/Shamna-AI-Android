'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {gateway,signed,ROUTE}=require('./facebook-video-http.cjs');
test('authenticated HTTP processing, replay guard, legacy route preservation',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fb-http-test-'));
 const key=crypto.randomBytes(32).toString('hex');
 const legacy=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/plain'});r.end('legacy:'+q.url)});
 let server;
 try{
  await new Promise(r=>legacy.listen(0,'127.0.0.1',r));
  server=gateway({key,port:0,legacyPort:legacy.address().port});if(!server.listening)await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal(await (await fetch(base+'/health')).text(),'legacy:/health');
  const input=path.join(dir,'input.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=320x240:rate=15:duration=3','-f','lavfi','-i','sine=frequency=440:duration=3','-c:v','libx264','-threads','1','-c:a','aac','-y',input]);
  const bytes=await fs.readFile(input),hash=crypto.createHash('sha256').update(bytes).digest('hex'),source='nahermedia:999',time=String(Date.now()),nonce=crypto.randomBytes(16).toString('hex');
  const headers={'content-type':'video/mp4','content-length':String(bytes.length),'x-source-key':source,'x-original-sha256':hash,'x-request-time':time,'x-request-nonce':nonce,'x-request-signature':signed(key,source,hash,time,nonce,bytes.length)};
  const post=h=>fetch(base+ROUTE,{method:'POST',headers:h,body:bytes});
  const bad=await post({...headers,'x-request-signature':'0'.repeat(64)});assert.equal(bad.status,403);await bad.text();
  const good=await post(headers);assert.equal(good.status,200,await (good.status===200?Promise.resolve(''):good.text()));const output=Buffer.from(await good.arrayBuffer());
  const meta=JSON.parse(Buffer.from(good.headers.get('x-midan-video-metadata'),'base64url'));assert.equal(meta.original.sha256,hash);assert.equal(meta.outputSha256,crypto.createHash('sha256').update(output).digest('hex'));assert.equal(meta.branded.bytes,output.length);
  const replay=await post(headers);assert.equal(replay.status,409);await replay.text();
  const asyncPost=()=>{const t=String(Date.now()),n=crypto.randomBytes(16).toString('hex');return post({...headers,'x-request-time':t,'x-request-nonce':n,'x-request-signature':signed(key,source,hash,t,n,bytes.length),'x-midan-async':'1'});};
  let accepted;for(let i=0;i<30;i++){const x=await asyncPost();if(x.status===202){accepted=x;break}assert.equal(x.status,503);await x.text();await new Promise(r=>setTimeout(r,100));}assert.ok(accepted,'server accepted next task after cleanup');await accepted.text();
  let cached;for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,100));const x=await asyncPost();if(x.status===200){cached=x;break}assert.equal(x.status,202);await x.text();}
  assert.ok(cached,'asynchronous output became available');
  const out=Buffer.from(await cached.arrayBuffer());const info=JSON.parse(Buffer.from(cached.headers.get('x-midan-video-metadata'),'base64url'));assert.equal(info.outputSha256,crypto.createHash('sha256').update(out).digest('hex'));assert.equal(info.original.sha256,hash);
  const originalPost=(auth=true)=>{const t=String(Date.now()),n=crypto.randomBytes(16).toString('hex');return post({...headers,'x-request-time':t,'x-request-nonce':n,'x-request-signature':signed(key,source,hash,t,n,bytes.length,auth),'x-midan-async':'1','x-midan-mode':'original-v1'})};
  const deny=await originalPost(false);assert.equal(deny.status,403);await deny.text();
  let original;
  for(let i=0;i<100;i++){const x=await originalPost();if(x.status===200){original=x;break}assert.equal(x.status,202);await x.text();await new Promise(r=>setTimeout(r,100))}
  assert.ok(original);assert.equal(JSON.parse(Buffer.from(original.headers.get('x-midan-video-metadata'),'base64url')).branded.layoutVersion,'original-v1');
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),bytes);
  const after=await asyncPost();assert.equal(after.status,200);assert.deepEqual(Buffer.from(await after.arrayBuffer()),out);
  const lookup=(digest=hash,auth=true,n=crypto.randomBytes(16).toString('hex'))=>{const t=String(Date.now());return fetch(base+ROUTE,{method:'POST',headers:{...headers,'content-length':'0','x-original-sha256':digest,'x-request-time':t,'x-request-nonce':n,'x-request-signature':signed(key,source,digest,t,n,0,false,auth),'x-midan-async':'1','x-midan-lookup':'1'},body:new Uint8Array(0)})};
  assert.equal((await lookup(hash,false)).status,403);
  assert.equal((await lookup('a'.repeat(64))).status,404);
  const token=crypto.randomBytes(16).toString('hex'),lookedUp=await lookup(hash,true,token);
  assert.equal(lookedUp.status,200);assert.deepEqual(Buffer.from(await lookedUp.arrayBuffer()),out);
  assert.equal((await lookup(hash,true,token)).status,409);
  const second=path.join(dir,'second.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=red:size=240x320:rate=25:duration=2','-f','lavfi','-i','sine=frequency=880:duration=2','-c:v','libx264','-threads','1','-c:a','aac','-y',second]);
  const clips=[bytes,await fs.readFile(second)],head=Buffer.alloc(8);head.write('MDV1');head.writeUInt32BE(clips.length,4);const ordered=clips.map(b=>{const h=Buffer.alloc(36);h.writeUInt32BE(b.length);crypto.createHash('sha256').update(b).digest().copy(h,4);return Buffer.concat([h,b])});const pack=Buffer.concat([head,...ordered]),groupHash=crypto.createHash('sha256').update(pack).digest('hex');
  const groupPost=()=>{const t=String(Date.now()),n=crypto.randomBytes(16).toString('hex');return fetch(base+ROUTE,{method:'POST',headers:{...headers,'content-type':'application/x-midan-video-group','content-length':String(pack.length),'x-original-sha256':groupHash,'x-request-time':t,'x-request-nonce':n,'x-request-signature':signed(key,source,groupHash,t,n,pack.length),'x-midan-async':'1'},body:pack})};
  const blocked=await groupPost();assert.equal(blocked.status,422);assert.equal((await blocked.json()).state,'multiple_video_attachments_unsupported');
  assert.equal(await (await fetch(base+'/old-route')).text(),'legacy:/old-route');
 }finally{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));legacy.closeAllConnections();await new Promise(r=>legacy.close(r));await fs.rm(dir,{recursive:true,force:true});}
});

test('ISF uses canonical public source with ordinary branding',()=>{
 const {sourcePolicy}=require('./facebook-video-brand.cjs');
 assert.deepEqual(sourcePolicy('isfmoisy:513'),{allowed:true,private:false});
 for(const name of ['isfmoisy2:513','isfmoisy:513:1','ISFMOISY:513','voice:isfmoisy:513','isfmoisy:'])assert.equal(sourcePolicy(name).allowed,false);
});
