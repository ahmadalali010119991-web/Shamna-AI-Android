import assert from 'node:assert/strict';
function collapseRepeatedLead(s){
 if(typeof s!=='string')return s;
 const m=/^([^\r\n]{24,350})\r?\n(?:[ \t]*\r?\n)*([^\r\n]{24,420})(?=\r?\n|$)/u.exec(s);
 if(!m)return s;
 const key=t=>t.normalize('NFC').replace(/ـ+\.ـ+/gu,'').replace(/[ـ\u200B\u200E\u200F]/gu,'').replace(/[ \t]+/gu,' ').trim();
 return key(m[1])===key(m[2])?m[1]+s.slice(m[0].length):s;
}

const input="يجلس مظلوم يحتسي قهوته التركية مع وزير الإعلام ويناقش سبل الحد من الخطاب التحريضي وكأن المشكلة في مكان آخر\n\nيجلس مظلوم يحتسي قهوته التركية مع وزير الإعلام ويناقش سبل الحد من الخـ.ـطاب التـحريضي وكأن المشكلة في مكان آخر";
assert.equal(collapseRepeatedLead(input+'\n\nTAIL'),input.split('\n')[0]+'\n\nTAIL');
const s='الرئيس في كلمته أمام المؤتمر يعلن افتتاح 12 مدرسة';for(const t of [s.replace('12','13'),s.replace('يعلن','لا يعلن'),s+' جديدة',s.replace('مدرسة','جامعة')])assert.equal(collapseRepeatedLead(s+'\n\n'+t),s+'\n\n'+t);assert.equal(collapseRepeatedLead(s+'\n'+s),s);console.log('6 passed');