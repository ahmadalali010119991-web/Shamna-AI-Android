'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {mkdtemp,rm,stat}=require('node:fs/promises');
const os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {prepareVideo}=require('./facebook-video-prepare.cjs');
const {sourcePolicy}=require('./facebook-video-brand.cjs');
const {near}=require('./video-fingerprint.cjs');
test('preparation, public cross-source duplicate, private exception, and closed rights policy',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'midan-video-test-'));
 try{
  const input=path.join(dir,'in.mp4'),other=path.join(dir,'reencoded.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=640x360:rate=15:duration=6','-f','lavfi','-i','sine=frequency=440:duration=6','-c:v','libx264','-threads','1','-c:a','aac','-y',input]);
  execFileSync('ffmpeg',['-v','error','-i',input,'-vf','scale=480:270','-c:v','libx264','-crf','30','-threads','1','-c:a','copy','-y',other]);
  const registry=[];
  const reserve=async(key,pos,sha256,durationMs,version,frames)=>{
   if(registry.some(x=>x.key===key&&x.pos===pos))return 'existing_reserved';
   const record={key,pos,sha256,durationMs,version,frames};
   if(!sourcePolicy(key).private&&registry.some(x=>!sourcePolicy(x.key).private&&near(x,record)))return registry.some(x=>x.sha256===sha256)?'duplicate_public':'duplicate_visual';
   registry.push(record);return 'reserved';
  };
  const run=(sourceKey,file=input,extra={})=>prepareVideo({input:file,output:path.join(dir,sourceKey.replaceAll(':','-')+'.mp4'),sourceKey,mediaRightsVerified:true,reserve,...extra});
  const first=await run('nahermedia:1');assert.equal(first.state,'prepared');assert.ok((await stat(first.output)).size>0);
  assert.equal((await run('alkhabour:2')).state,'duplicate_public');
  const re=await run('d24net:3',other);assert.equal(re.state,'duplicate_visual');await assert.rejects(stat(path.join(dir,'d24net-3.mp4')));
  assert.equal((await run('private-source99:4')).state,'prepared');assert.equal((await run('private-source99:5')).state,'prepared');
  assert.equal((await run('private-source99:4',input,{output:path.join(dir,'retry.mp4')})).state,'existing_reserved');
  assert.equal((await run('sana:6')).state,'rejected');assert.equal((await run('voice:suhebb0:7',input,{mediaRightsVerified:false})).state,'rejected');
  const failure=path.join(dir,'failure.mp4');await assert.rejects(run('voice:suhebb0:8',input,{output:failure,reserve:async()=>{throw Error('db unavailable')}}));await assert.rejects(stat(failure));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('normal HD quality is retained and compact fallback is used only when size requires it',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'midan-low-quality-test-'));
 try{
  const input=path.join(dir,'in.mp4'),output=path.join(dir,'out.mp4');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=1280x720:rate=25:duration=4','-f','lavfi','-i','sine=frequency=440:duration=4','-c:v','libx264','-crf','18','-threads','1','-c:a','aac','-y',input]);
  const {brandVideo}=require('./facebook-video-brand.cjs');
  const normal=path.join(dir,'normal.mp4'),full=await brandVideo(input,normal,'nahermedia:123');
  assert.equal(full.width,1280);assert.equal(full.height,720);assert.equal(full.quality,'normal');
  const fps=f=>JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=avg_frame_rate','-of','json',f])).streams[0].avg_frame_rate;
  assert.equal(fps(normal),fps(input));
  const maxBytes=Math.max(150000,Math.floor(full.bytes*.6));assert.ok(full.bytes>maxBytes);
  const meta=await brandVideo(input,output,'nahermedia:123',{maxBytes});
  assert.equal(meta.width,640);assert.equal(meta.height,360);assert.equal(meta.quality,'compact');
  assert.equal(fps(output),'15/1');
  assert.ok(Math.abs(meta.duration-4)<.25);
  assert.ok((await stat(output)).size<(await stat(input)).size*.6);
  const audioDigest=f=>execFileSync('ffmpeg',['-v','error','-i',f,'-map','0:a:0','-c','copy','-f','hash','-hash','sha256','-']).toString().trim();
  assert.equal(audioDigest(input),audioDigest(output));assert.equal(audioDigest(input),audioDigest(normal));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('branding panels remain inside frame at compact and portrait sizes',()=>{
 const {overlayLayout,overlaySvg}=require('./facebook-video-brand.cjs');
 for(const [w,h] of [[640,360],[360,640],[360,360],[240,426],[120,120],[1920,1080]]){
  const l=overlayLayout(w,h);assert.ok(l.tx>=0&&l.tx+l.tw<=w);assert.ok(l.by>=0&&l.by+l.bh<=h);assert.ok(l.bx+l.bw<=w);assert.ok(l.font>=7);
  const svg=overlaySvg(w,h);assert.ok(svg.includes('@maydan_alkhabar')&&svg.includes('@maydan.alkhabar')&&svg.includes('ميدان الخبر'));assert.ok(svg.includes('font-weight="bold"')&&svg.includes('fill="#ffffff"'));
 }
});
