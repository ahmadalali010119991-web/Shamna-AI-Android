export function cleanNews(value,privateItem=false){
 if(typeof value!=='string')return value;
 let s=value.replace(/(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{1,2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*|[\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}])/gu,'')
 .replace(/د[ـ.\u064B-\u065F\u200B-\u200F]*ا[ـ.\u064B-\u065F\u200B-\u200F]*ع[ـ.\u064B-\u065F\u200B-\u200F]*ش/gu,'تنظيم الدولة')
 .replace(/تنظيم\s+تنظيم الدولة/gu,'تنظيم الدولة')
 .replace(/#تنظيم الدولة/gu,'#تنظيم_الدولة');
 if(privateItem)s=s.replace(/^[\s\u200b]*(?:(?:خبر|صور|فيديو|منشور) من المصدر الخاص|خاص بميدان الخبر|من مصادر خاصة بميدان الخبر|المصدر\s*[:：]\s*خاص بميدان الخبر)(?:[ \t]*[|:：\-–—]\s*|[ \t]*$)/gmu,'');
 return s.trim();
}
export const showLink=a=>['sana','alekhbariahsy','anadolu','anadolu-telegram'].includes(a?.sourceId);
export function cleanArticle(a){
 const priv=a.sourceId==='private-source99';
 const fullText=cleanNews(a.fullText,priv),title=cleanNews(a.title,priv);
 const first=String(fullText||'').split(/\n|[.!؟؛](?:\s|$)/u).find(x=>x.trim().length>=10&&x.trim().length<=162&&!/[:：،…]$/u.test(x.trim()));
 return {...a,title:title||first?.trim()||(priv?'خبر':title),fullText,...typeof a.summary==='string'?{summary:cleanNews(a.summary,priv)}:{}};
}
