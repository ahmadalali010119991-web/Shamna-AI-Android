// Conservative cross-source duplicate policy. No I/O, no posting.
// Same source IDs remain the responsibility of the existing immutable identity guard.
export const WINDOW_MS=60*60*1000;
const stop=new Set('عاجل عاجله اخبار خبر الان اليوم امس منذ قبل بعد خلال كما حيث في من الى عن على مع عبر لدى لدي هذا هذه ذلك تلك هناك هنا الذي التي الذين ان إن انه انها كان كانت يكون تكون تم قد لقد هو هي هم ما وذلك ايضا وفقا وفق بحسب افاد افادت اعلن اعلنت قال قالت ذكر ذكرت نقلت نقل وتابع تابعونا المزيد التفاصيل ميدان الخبر المصدر'.split(' ').map(normalize));
function normalize(s){
 return String(s??'').normalize('NFKC').toLowerCase()
 .replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\u064b-\u065f\u0670\u0640]/gu,'')
 .replace(/[أإآٱ]/gu,'ا').replace(/ى/gu,'ي')
 .replace(/[٠-٩۰-۹]/gu,c=>String(c.charCodeAt(0)%16))
 .replace(/\s+/gu,' ').trim();
}
function clean(s){
 return normalize(String(s??'').split(/\r?\n/).filter(l=>! /^(?:\s*(?:المصدر|مصدر الخبر)\s*[:：]|\s*(?:تابعونا على تيليجرام|اقرأ المصدر الأصلي)\s*$)/u.test(l)).join('\n'))
 .replace(/https?:\/\/\S+|(?:^|\s)@[a-z0-9_]+/giu,' ')
 .replace(/[^\p{L}\p{N}]+/gu,' ').replace(/\s+/gu,' ').trim();
}
const equiv=[
 [/القاء القبض على|القبض على|القبض علي|القبض|الاعتقالات|اعتقالات|اعتقال|اعتقلت|اعتقل|توقيف|اوقفت|اوقف/gu,' اعتقال '],
 [/اندلاع حريق|اندلع حريق|نشوب حريق|نشب حريق|حريق/gu,' حريق '],
 [/اصيب|اصيبت|اصابة|اصابات|جرحي|جريح/gu,' اصابة '],
 [/منزل|المنازل|منازل|المنزل|بيت|البيت/gu,' منزل '],
 [/شخصان|شخصين|شخصين اثنين/gu,' 2 شخص '],
 [/شخص واحد/gu,' 1 شخص '],
 [/اثنان|اثنين|اثنتان|اثنتين/gu,' 2 '],
 [/ثلاثة|ثلاث/gu,' 3 '],
 [/اربعة|اربع/gu,' 4 '],
 [/خمسة|خمس/gu,' 5 '],
 [/عدد من|احد من|احد/gu,' ']
];
function canonical(s){let x=clean(s);for(const [a,b] of equiv)x=x.replace(a,b);return x.replace(/\s+/gu,' ').trim();}
function tokens(s){return new Set(canonical(s).split(' ').map(t=>t.replace(/^(?:وال|فال|بال|كال|لل)(?=.{4,}$)/u,'').replace(/^ال(?=.{4,}$)/u,'')).filter(t=>t.length>=2&&!stop.has(t)));}
const protect=/^(?:لا|لم|لن|ليس|ليست|نفي|نفت|نفى|الغاء|الغي|تراجع|ارتفاع|انخفاض|زيادة|تعديل|تحديث|تصحيح|انتهاء|استئناف|تعليق|تمديد|جديد|جديدة|لاحقا)$/u;
const facts=s=>[...new Set(canonical(s).split(' ').filter(x=>/^\d+$/u.test(x)||protect.test(x)))].sort().join('|');
function overlap(a,b){const shared=[...a].filter(x=>b.has(x)).length;return {shared,jaccard:shared/(a.size+b.size-shared||1),minCoverage:shared/(Math.min(a.size,b.size)||1),maxCoverage:shared/(Math.max(a.size,b.size)||1)};}
function body(a){return a.fullText||a.summary||a.title||'';}
function time(a){return Date.parse(a.publishedAt||a.published_at||'');}
export function compareEvents(a,b){
 // A new owner-channel message is always eligible, regardless of earlier content.
 // Exact message identity is still handled by the existing transport idempotency.
 if(a?.id&&a.id===b?.id)return {decision:'same_identity',reason:'existing_idempotency'};
 if(a?.sourceId==='private-source99')return {decision:'distinct',reason:'owner_source_exempt'};
 if(!a||!b||!Number.isFinite(time(a))||!Number.isFinite(time(b))||Math.abs(time(a)-time(b))>=WINDOW_MS)return {decision:'distinct',reason:'outside_window'};
 if(a.id&&a.id===b.id)return {decision:'same_identity',reason:'existing_idempotency'};
 const ax=clean(body(a)),bx=clean(body(b));
 if(ax.length<35||bx.length<35)return {decision:'distinct',reason:'insufficient_content'};
 // Protect numerical changes, negation, corrections and updates even at high similarity.
 if(facts(body(a))!==facts(body(b)))return {decision:'distinct',reason:'changed_facts'};
 for(const k of ['country','province','city'])if(a[k]&&b[k]&&normalize(a[k])!==normalize(b[k]))return {decision:'distinct',reason:'different_location'};
 if(ax===bx)return {decision:'duplicate',reason:'exact_normalized_body'};
 const aa=tokens(body(a)),bb=tokens(body(b)),o=overlap(aa,bb),h=overlap(tokens(a.title||''),tokens(b.title||''));
 // A high-precision rule, not a claim of full semantic equivalence.
 // Near-duplicates with possible new facts are candidates for review, not silently discarded.
 const extra=[...aa].filter(t=>!bb.has(t)), priorExtra=[...bb].filter(t=>!aa.has(t));
 if(aa.size>=7&&bb.size>=7&&o.shared>=7&&o.jaccard>=0.88&&o.maxCoverage>=0.93&&h.minCoverage>=0.8&&extra.length<=1&&priorExtra.length<=1)
  return {decision:'review',reason:'strong_lexical_similarity',...o,titleCoverage:h.minCoverage};
 if(aa.size>=5&&bb.size>=5&&canonical(body(a))===canonical(body(b)))return {decision:'review',reason:'conservative_equivalent_body'};
 if(o.shared>=5&&o.jaccard>=0.55&&h.minCoverage>=0.5)return {decision:'review',reason:'possible_same_event',...o,titleCoverage:h.minCoverage};
 return {decision:'distinct',reason:'different_content',...o};
}
export function hidePrivateAttribution(a){
 if(a?.sourceId!=='private-source99')return a;
 // Public presentation only. The internal draft, source URL, signatures, media receipts and identities are unchanged.
 return {...a,source:'',sourceName:'',sourceUrl:'',originalPostUrl:'',hideSourceName:true,hideSourceAttribution:true};
}
