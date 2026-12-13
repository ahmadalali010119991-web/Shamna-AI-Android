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
  assert.equal((await run('euphrats-post:2')).state,'duplicate_public');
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
  assert.equal(full.width,1280);assert.equal(full.height,720+full.footerHeight);assert.equal(full.quality,'normal');assert.equal(full.layoutVersion,'midan-adaptive-v4');assert.equal(full.endSlateSeconds,undefined);
  const fps=f=>JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=avg_frame_rate','-of','json',f])).streams[0].avg_frame_rate;
  assert.equal(fps(normal),fps(input));
  const maxBytes=Math.max(150000,Math.floor(full.bytes*.6));assert.ok(full.bytes>maxBytes);
  const meta=await brandVideo(input,output,'nahermedia:123',{maxBytes});
  assert.ok([640,960,1280].includes(meta.width));assert.equal(meta.height,meta.width*9/16+meta.footerHeight);assert.equal(meta.quality,'compact');assert.equal(meta.layoutVersion,'midan-adaptive-v4');assert.equal(meta.endSlateSeconds,undefined);
  assert.equal(fps(output),meta.width===640?'15/1':fps(input));
  assert.ok(Math.abs(meta.duration-4)<.25);
  assert.ok((await stat(output)).size<(await stat(input)).size*.6);
  const audioDigest=f=>execFileSync('ffmpeg',['-v','error','-i',f,'-map','0:a:0','-c','copy','-f','hash','-hash','sha256','-']).toString().trim();
  assert.equal(audioDigest(input),audioDigest(output));assert.equal(audioDigest(input),audioDigest(normal));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('branding panels remain inside frame at compact and portrait sizes',()=>{
 const {overlayLayout,overlaySvg}=require('./facebook-video-brand.cjs');
 for(const [w,h] of [[640,360],[360,640],[360,360],[240,426],[120,120],[1920,1080]]){
  const l=overlayLayout(w,h);assert.ok(l.tx>=0&&l.tx+l.tw<=w);assert.ok(l.by>=0&&l.by+l.bh<=h);assert.ok(l.bx+l.bw<=w);assert.ok(l.font>=3);assert.ok(l.ty>=0&&l.ty+l.th<=h);assert.ok(l.by>=h*.75);assert.ok(l.bx>=0&&l.bw>0);
  const svg=overlaySvg(w,h,require('node:fs').readFileSync('/tmp/midan-facebook-approved-logo.png'));assert.ok(svg.includes('@maydan_alkhabar')&&svg.includes('@maydan.alkhabar')&&svg.includes('ميدان الخبر'));assert.ok(svg.includes('font-weight="bold"')&&svg.includes('fill="#ffffff"'));
 }
});

test('Khabour only: original length, top-right coverage and silent 5.5 second full-frame end slate',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'midan-khabour-test-'));
 try{
  const input=path.join(dir,'input.mp4'),out=path.join(dir,'khabour.mp4'),logo=path.join(dir,'logo.png');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=white:size=128x128','-frames:v','1','-threads','1',logo]);
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=red:size=360x640:rate=20:duration=16','-f','lavfi','-i','sine=frequency=440:duration=16','-c:v','libx264','-threads','1','-c:a','aac','-y',input]);
  const {brandVideo,khabourLayout}=require('./facebook-video-brand.cjs');
  const m=await brandVideo(input,out,'alkhabour:77647',{logoPath:logo});assert.equal(m.endSlateSeconds,5.5);assert.equal(m.layoutVersion,'midan-adaptive-v4');assert.ok(Math.abs(m.duration-16)<.1);
  const pixel=(t,x,y)=>execFileSync('ffmpeg',['-v','error','-ss',String(t),'-i',out,'-frames:v','1','-vf','crop=2:2:'+x+':'+y,'-pix_fmt','rgb24','-f','rawvideo','-']);
  const red=p=>p[0]>150&&p[1]<80&&p[2]<80;
  assert.ok(red(pixel(10.4,20,320)));assert.ok(!red(pixel(10.55,20,320)));
  const L=khabourLayout(360,640,m.box);assert.ok(!red(pixel(1,L.x+4,L.y+4)));
  assert.ok(red(pixel(1,20,420)));
  const {khabourOverlay}=require('./facebook-video-brand.cjs');const png=require('node:fs').readFileSync(logo);
  for(const [w,h] of [[360,640],[640,360],[1080,1920],[1920,1080]]){const svg=khabourOverlay(w,h,png);assert.ok(svg.includes('data:image/png;base64,')&&svg.includes('@maydan_alkhabar')&&svg.includes('@maydan.alkhabar')&&svg.includes('rx=')&&svg.includes('#d9ad54'));}
  const loud=(start,len)=>{const b=execFileSync('ffmpeg',['-v','error','-ss',String(start),'-i',out,'-t',String(len),'-vn','-f','s16le','-ac','1','-ar','8000','-']);let max=0;for(let i=0;i+1<b.length;i+=2)max=Math.max(max,Math.abs(b.readInt16LE(i)));return max;};
  assert.ok(loud(.5,1)>100);assert.ok(loud(10.7,5)<5);
  const center=pixel(12,180,288);assert.ok(center[0]>200&&center[1]>200&&center[2]>200,'logo is visible in end slate');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('six sources share the same on-frame branding, only Khabour has a silent end slate',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'midan-unified-test-'));
 try{
 const input=path.join(dir,'input.mp4');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=red:size=240x426:rate=20:duration=7','-f','lavfi','-i','sine=frequency=440:duration=7','-c:v','libx264','-threads','1','-c:a','aac','-y',input]);
 const {brandVideo,overlayLayout,overlaySvg}=require('./facebook-video-brand.cjs'),logo=require('node:fs').readFileSync('/tmp/midan-facebook-approved-logo.png');
 const layout=overlayLayout(240,426);
 const svg=overlaySvg(240,426,logo);const labels=[...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>(@maydan[^<]+)<\/text>/g)];assert.equal(labels.length,2);assert.equal(labels[0][2],labels[1][2]);assert.ok(Number(labels[0][1])<Number(labels[1][1]));assert.ok(Number(labels[0][2])>426*.75);
 const sources=['nahermedia:11','d24net:12','euphrats-post:13','voice:suhebb0:14','private-source99:15','alkhabour:16'];
 const digest=f=>execFileSync('ffmpeg',['-v','error','-ss','0.5','-i',f,'-frames:v','1','-map','0:v:0','-f','hash','-hash','sha256','-']).toString().trim();
 let expected;
 for(let i=0;i<sources.length;i++){
  const out=path.join(dir,'out'+i+'.mp4'),m=await brandVideo(input,out,sources[i]);assert.equal(m.layoutVersion,'midan-adaptive-v4');assert.equal(m.endSlateSeconds,i===5?7*.2:undefined);
  const d=digest(out);if(i===0)expected=d;else if(i!==5)assert.equal(d,expected);else{const p=execFileSync('ffmpeg',['-v','error','-ss','0.5','-i',out,'-frames:v','1','-vf','crop=2:2:'+String(4)+':'+String(426+4),'-pix_fmt','rgb24','-f','rawvideo','-']);assert.ok(p[0]<140&&p[2]>p[0]);}
  if(i!==5){const a=f=>execFileSync('ffmpeg',['-v','error','-i',f,'-map','0:a:0','-c','copy','-f','hash','-hash','sha256','-']).toString().trim();assert.equal(a(out),a(input));}
 }
 }finally{await rm(dir,{recursive:true,force:true});}
});
