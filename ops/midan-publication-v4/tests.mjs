import {prepare,selfTest} from './publisher/transport.mjs';
import {cleanArticle,cleanNews,showLink} from './publisher/publication-policy.mjs';
import assert from 'node:assert/strict';
console.log('transport fixtures',(await selfTest()).passed.length);
assert.equal(cleanNews("📢 تنظيم د.ا.ع.ش 👨‍👨‍👧‍👦"),"تنظيم الدولة");
assert.equal(cleanNews("🚨 دَاعـش 12 🇸🇾"),"تنظيم الدولة 12");
assert.equal(cleanArticle({sourceId:'private-source99',title:'خبر من المصدر الخاص',fullText:'التفاصيل كاملة كما وصلت من المرسل'}).title,'التفاصيل كاملة كما وصلت من المرسل');
for(const [id,channel,source] of [['alkhabour','alkhabour','شبكة الخابور الإعلامية'],['alekhbariahsy','AlekhbariahSY','الإخبارية السورية'],['anadolu-telegram','aa_arabic','وكالة الأناضول'],['d24net','D24net','دير الزور 24'],['nahermedia','nahermedia','نهر ميديا'],['euphrats-post','Euphrats_post','فرات بوست']]){
for(const n of [1,22]){
const a={sourceId:id,source,sourceKey:id+':1234',sourceUrl:'https://t.me/'+channel+'/1234',id:id+'-1234',sourceMediaKind:'text',hasOriginalVideo:false,images:[],regionalReference:true,regionalPhotoRefs:[],regionalExcerptSha256:'a'.repeat(64),editorialVersion:'complete-clause-v2-attributed',title:'وزارة الصحة: افتتاح مشفى جديد في مدينة حلب',fullText:'وزارة الصحة:\n\n'+('تم اليوم افتتاح مستشفى جديد في حلب 🚑  لاستقبال المرضى. '.repeat(n)),mediaRightsVerified:true,publishedAt:new Date().toISOString()};
const r=prepare({source_key:a.sourceKey,source_url:a.sourceUrl,rights_basis:'original_summary',article_draft:JSON.stringify(a)});
assert.equal(r.state,'prepared');const body=JSON.parse(r.transport.body);
assert.equal(body.text.includes(a.sourceUrl),showLink(a));assert(!body.text.includes('🚑'));assert.equal(body.text.split('لاستقبال').length,n+1);
}}
console.log('12 long/short source checks OK')