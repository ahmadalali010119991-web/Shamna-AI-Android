export function completeHeadline(raw,max=180){
 const dangling=/(?:^|\s)(?:من|في|إلى|الى|على|عن|مع|حتى|أن|ان|إن|بأن|الذي|التي|الذين|و|أو|بسبب|خلال|بعد|قبل|عبر|نحو|ضد|بين)$/u;
 const clean=s=>s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/https?:\/\/\S+/gi,'').replace(/ـ[\s.ـ]*ـ/g,'').replace(/ـ/g,'').replace(/^[\s📌🔴🟢⚡️▪️•]+/u,'').replace(/^#?(?:عاجل جداً|عاجل جدًا|عاجل)\s*[:|：\-–—]+\s*/u,'').replace(/#/g,'').replace(/_/g,' ').replace(/\.{2,}\s+(?=\S)/g,': ').replace(/\s+/g,' ').trim();
 const valid=x=>x.length>=10&&x.length<=max&&/\p{Script=Arabic}/u.test(x)&&!dangling.test(x)&&!/[.…]{2,}$|…$/.test(x)&&!/^مقتطف من\s/u.test(x);
 for(const line of String(raw??'').split(/\r?\n/)){
  const s=line.trim();if(!s||/^(?:#\S+\s*)+$/.test(s)||/^#[^:]{1,60}:\s*$/.test(s)||/^(تابعونا|اشترك|للتواصل|للاشتراك|انضموا|للمزيد|شاهد البث)/u.test(s))continue;
  const lead=clean(s);if(lead.length<10||!/\p{Script=Arabic}/u.test(lead)||/^[^:]{1,60}:\s*$/.test(lead))continue;
  const unit=lead.split(/(?<=[.!؟؛])\s+/u)[0].trim();
  if(/[.…]{2,}$|…$/.test(unit))return null;
  let candidate=unit.replace(/[.!؟؛…،:]+$/u,'').trim();
  if(valid(candidate)){
    if(candidate.length>100&&candidate.includes(' خلال ')){const short=candidate.split(' خلال ')[0].trim();if(short.length>=45&&valid(short))return short;}
    return candidate;
  }
  if(candidate.length>max){const head=candidate.split(/[،؛]\s+|\s+[—–]\s+/u)[0].trim();if(head.length>=35&&valid(head)&&!/(?:يُرجّح|يرجح|يحتمل|يشتبه|بحسب|وفق)$/u.test(head))return head;}
  return null;
 }
 return null;
}

export function ownerHeadline(raw,max=170){
 const s=String(raw??'').trim();if(!s)return 'صور';
 const t=completeHeadline(s,max);if(t)return t;
 if(s.length<=max)return s;
 return 'خبر';
}
