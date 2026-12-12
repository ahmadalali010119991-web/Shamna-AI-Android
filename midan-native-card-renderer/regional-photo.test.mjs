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
 await assert.rejects(compose({...x,body:'نص '.repeat(700)},image),/overflow/);
});
