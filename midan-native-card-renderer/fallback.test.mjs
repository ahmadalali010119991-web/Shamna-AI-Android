import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {regionalCard,compose} from './regional-photo.mjs';
const base={source:'alkhabour',title:'خبر تجريبي',body:'خبر تجريبي، لاختبار الإخراج باللغة العربية مع ABC.',url:'https://cdn4.telesco.pe/file/'+'a'.repeat(50)+'.jpg'};
const fail=async()=>{throw Error('unavailable')};
test('never render invalid sources or remote URLs',async()=>{
 for(const source of ['private-source99','sana','nahermedia-x',''])await assert.rejects(regionalCard({...base,source},fail),/invalid/);
 await assert.rejects(regionalCard({...base,url:'https://example.org'},fail),/invalid/);
});
test('successful photos take precedence',async()=>{
 const bytes=Buffer.from('ok');assert.equal((await regionalCard(base,async()=>bytes)).bytes,bytes);
});
test('approved Arabic templates when download fails or attached card cannot be cropped',async()=>{
 const red=await sharp({create:{width:800,height:1000,channels:3,background:'#ba0000'}}).jpeg().toBuffer();
 for(const [item,mode] of [[{},'News'],[{source:'nahermedia',priority:'urgent'},'Urgent'],[{title:'عاجل | اختبار'},'Urgent'],[{title:'قائد الأمن الداخلي في محافظة الحسكة العميد مروان العلي'},'Statement'],[{source:'euphrats-post',body:base.title},'News'],[{body:'العربية '.repeat(500)},'News']]){
  const x=Object.freeze({...base,...item}),out=await regionalCard(x,item.source?i=>compose(i,red):fail);
  const m=await sharp(out.bytes).metadata();assert.equal(out.mode,mode);assert.equal(m.format,'jpeg');assert.equal(m.width,1254);assert.equal(m.height,1410);
 }
});
