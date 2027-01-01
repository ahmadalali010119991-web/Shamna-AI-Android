import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {valid,compose} from './regional-photo.mjs';
test('exact source allowlist, title fit and frame',async()=>{
 const x={url:'https://cdn4.telesco.pe/file/'+'a'.repeat(60)+'.jpg',title:'اختبار  ميدان الخبر',source:'alkhabour'};
 for(const source of ['alkhabour','euphrats-post','nahermedia'])assert.ok(valid({...x,source}));
 for(const source of ['alkhabour2','private-source99','d24net','sana',''])assert.ok(!valid({...x,source}));
 assert.ok(!valid({...x,url:'https://example.com/image.jpg'}));
 const photo=await sharp({create:{width:800,height:1000,channels:3,background:'#bababa'}}).composite([{input:Buffer.from('<svg width="800" height="1000"><rect y="600" width="800" height="400" fill="#126154"/></svg>')}]).jpeg().toBuffer();
 const out=await sharp(await compose(x,photo)).metadata();
 assert.equal(out.width,1254);assert.equal(out.height,1254);
 await assert.rejects(compose({...x,title:'عنوان'.repeat(100)},photo),/overflow/);
});
test('retain wide photos, reject unknown text layouts and crop the second Khabour frame',async()=>{
 const {cropBox}=await import('./regional-photo.mjs');
 const make=(width,height,svg)=>sharp({create:{width,height,channels:3,background:'#999999'}}).composite([{input:Buffer.from('<svg width="'+width+'" height="'+height+'">'+svg+'</svg>')}]).jpeg().toBuffer();
 assert.equal((await cropBox('alkhabour',await make(800,450,''))).height,450);
 await assert.rejects(cropBox('alkhabour',await make(640,800,'')),/layout/);
 const second=await make(640,800,'<rect y="600" width="640" height="200" fill="#222"/><rect x="70" y="540" width="510" height="100" fill="#43a8aa"/>');
 const b=await cropBox('alkhabour',second);assert.ok(b.top>75&&b.top+b.height<540);
});
test('side statement template uses only the speaker column and fits full text',async()=>{
 const {cropBox}=await import('./regional-photo.mjs');
 const svg='<svg width="800" height="800"><rect x="360" y="120" width="405" height="610" fill="white"/><rect x="540" y="20" width="230" height="35" fill="white"/><rect x="720" y="96" width="60" height="60" fill="#469390"/></svg>';
 const image=await sharp({create:{width:800,height:800,channels:3,background:'#624336'}}).composite([{input:Buffer.from(svg)}]).jpeg().toBuffer();
 const box=await cropBox('alkhabour',image);
 assert.ok(box.statement&&box.width<360&&box.height<730);
 const x={source:'alkhabour',title:'تصريح رسمي',body:'الفقرة الأولى\n\nالفقرة الثانية'};
 const out=await sharp(await compose(x,image)).metadata();
 assert.equal(out.height,1568);
 const identity=await compose({...x,cardRole:'identity'},image);
 assert.deepEqual(identity,await compose({...x,cardRole:'identity',title:'عنوان مختلف',body:'نص مختلف'},image));
 await assert.rejects(compose({...x,body:'نص '.repeat(700)},image),/overflow/);
});

test('album identity ignores headline and body, retains photograph, rejects fallback',async()=>{
 const {regionalCard}=await import('./regional-photo.mjs');
 const x={source:'alkhabour',url:'https://cdn4.telesco.pe/file/'+'a'.repeat(60)+'.jpg',title:'عنوان أول',cardRole:'identity'};
 const pic=await sharp({create:{width:800,height:450,channels:3,background:'#baaba0'}}).jpeg().toBuffer();
 const other=await sharp({create:{width:800,height:450,channels:3,background:'#ad6245'}}).jpeg().toBuffer();
 const a=await compose(x,pic),b=await compose({...x,title:'عنوان مختلف',body:'نص مختلف'},pic);
 assert.deepEqual(a,b);assert.notDeepEqual(a,await compose(x,other));
 assert.notDeepEqual(a,await compose({...x,cardRole:'cover'},pic));
 assert.equal((await regionalCard(x,async()=>a)).mode,'album-identity');
 assert.equal((await regionalCard({...x,cardRole:'cover'},async()=>a)).mode,'album-cover');
 await assert.rejects(regionalCard(x,async()=>{throw Error('layout')}),/layout/);
 assert.ok(!valid({...x,cardRole:'unknown'}));
});

test('independent gallery family selects three formats and accepts only image data',async()=>{
 const {galleryTemplate,renderGalleryPhoto,GALLERY_TEMPLATES}=await import('./gallery-templates.mjs');
 assert.equal(Object.keys(GALLERY_TEMPLATES).length,3);
 const sizes=[[1000,500,'landscape'],[500,1000,'portrait'],[800,800,'square']];
 for(const [width,height,format] of sizes){
  assert.equal(galleryTemplate(width,height).id,'gallery-'+format+'-v1');
  const photo=await sharp({create:{width,height,channels:3,background:'#bd7650'}}).jpeg().toBuffer();
  const out=await sharp(await renderGalleryPhoto(photo)).metadata();
  assert.equal(out.width,1254);assert.equal(out.height,1254);
 }
 const photo=await sharp({create:{width:800,height:450,channels:3,background:'#baaba0'}}).jpeg().toBuffer();
 const x={source:'alkhabour',title:'عنوان الخبر'};
 assert.deepEqual(await compose(x,photo),await compose({...x,cardRole:'cover'},photo));
});

test('dispatch portrait uses the source studio and never replaces an album member with text',async()=>{
 const {dispatchCard}=await import('./regional-photo.mjs');
 const item={title:'ميدان الخبر',fullText:'ميدان الخبر',total:2,position:0};
 const src=await sharp({create:{width:800,height:450,channels:3,background:'#bababa'}}).jpeg().toBuffer();
 for(const position of [0,1]){
  const {jpg,mode}=await dispatchCard({...item,position},src,'alkhabour');
  const {width,height}=await sharp(jpg).metadata();
  assert.equal(mode,position?'identity':'cover');assert.equal(width,1080);assert.equal(height,1350);
 }
 const uncertain=await sharp({create:{width:700,height:700,channels:3,background:'#eee'}}).jpeg().toBuffer();
 await assert.rejects(dispatchCard(item,uncertain,'alkhabour'),/layout/);
 await assert.rejects(dispatchCard(item,src,'alekhbariahsy'),/studio_input/);
});

test('one visible lead despite tags and line wrapping, without losing any details',async()=>{
 const {studioBody}=await import('./regional-photo.mjs');
 const title='سوريا: الرئيس يُصدر مرسوماً بإعفاء الجرارات الزراعية والحصادات';
 const input='#سوريا:\nالرئيس يُصدر مرسوماً بإعفاء الجرارات الزراعية والحصادات';
 assert.equal(studioBody(title,input),title);
 const tail='، ونشر التفاصيل.\n#حلب ١٢:٣٠';
 assert.equal(studioBody(title,input+tail),title+tail);
 assert.equal(studioBody('دير الزور اليوم','#دير_الزور  اليوم'),'دير الزور اليوم');
 assert.equal(studioBody('عاجل | دمشق','#عاجل  | #دمشق\nتفاصيل'),'عاجل | دمشق\nتفاصيل');
 assert.equal(studioBody('دمشق 10','#دمشق 100'),'#دمشق 100');
 assert.equal(studioBody('سوريا: الرئيس يعلن','#سوريا:\nالرئيس ينفي'),'#سوريا:\nالرئيس ينفي');
 assert.equal(studioBody('سوريا: الرئيس','#سوريا: الرئاسة'),'#سوريا: الرئاسة');
 assert.equal(studioBody('رئيس الحكومة','أعلن رئيس الحكومة'),'أعلن رئيس الحكومة');
 assert.equal(studioBody('التكلفة 3.2','التكلفة 3.3'),'التكلفة 3.3');
 assert.equal(studioBody('القرار 5','القرار #5'),'القرار #5');
});
