// Original, checked Hasibat APK renderer adapter. No Telegram or scheduler here.
import {createHash} from 'node:crypto';
import {renderOriginalFx} from './hasibat-browser.mjs';
import {createCanvas,GlobalFonts,loadImage} from '@napi-rs/canvas';
const approvedAssets={
 'app-logo.png':['https://hasibat-web-pilot.hasibat-al-lira-services.workers.dev/original-renderer/app_logo.png','c5f90a8348ccaa3dbf3b30449c480aa832661edeeffb58c4c4401cdf8f96a259',51467],
 'font.ttf':['https://raw.githubusercontent.com/google/fonts/main/ofl/notokufiarabic/NotoKufiArabic%5Bwght%5D.ttf','494f6b61469d7a02a2d63f0fc4930bb007388d8cfe551de5eb98354e100889f3',434204]
};
let pinned=null;
const assets={read(name){const b=pinned?.[name];if(!b)throw Error('assets_not_ready');return b;}};
let pinnedPromise;
async function acquireAssets(fetcher=fetch){
 if(!pinnedPromise)pinnedPromise=Promise.all(Object.entries(approvedAssets).map(async ([name,[url,sha,size]])=>{
  const r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(7500)});
  if(!r.ok||!r.body||Number(r.headers.get('content-length')||0)>size)throw Error('original_asset_unavailable');
  const rd=r.body.getReader(),chunks=[];let n=0;try{for(;;){const a=await rd.read();if(a.done)break;if((n+=a.value.length)>size){await rd.cancel();throw Error('original_asset_size');}chunks.push(a.value);}}finally{rd.releaseLock();}
  const b=Buffer.concat(chunks);if(n!==size||createHash('sha256').update(b).digest('hex')!==sha)throw Error('original_asset_integrity');
  return [name,b];
 })).then(xs=>pinned=Object.fromEntries(xs)).catch(e=>{pinnedPromise=null;throw e;});
 return pinnedPromise;
}

const messages=[
  "الإسلام ليس متعبًا؛ الذي يتعب هو المسلم حين يبتعد عن مصدر قوته، ويترك عقله لغيره، ووقته لمنصته، وتربية أبنائه للصدفة.",
  "لا ينتصر الحق بمجرد كونه حقًا إذا عجز أهله عن شرحه وتمثيله؛ لأنه لا يحتاج إلى الكذب، بل يحتاج إلى حضور مستمر، وصوت واضح، وقدوة صادقة.",
  "الذي يُضعف المسلم ليس كثرة الشبهات، بل البعد عن مصدر قوته. فإذا عاد إلى كتاب ربه وسنة نبيه، وعرف ربه، وأتقن علوم عصره، نهض عزيزًا ثابتًا.",
  "مهما كان عمري، فأنا في حضرته صغير. ومهما علا قدري، فأنا ثمرة من ثمار خبرته. ومهما ظننت أنني أسرع منه، فأبي يعرف الطريق أكثر مني.",
  "استعادة التاريخ ليست بكاءً على الماضي، بل بداية لاستعادة المستقبل؛ فالأمة التي أنجبت الخوارزمي وابن الهيثم قادرة أن تنجب من جديد.",
  "الدفاع عن فضل علماء المسلمين لا يعني إنكار إنجازات غيرهم؛ فالإنصاف أن يُذكر السابق، والشارح، والمؤسس، والمطور، كلٌّ بقدره.",
  "كان المسلمون أصحاب حضارة كبرى؛ مدنهم مقصد للعلم، ولغتهم لغة المعرفة، وكتب علمائهم تُدرّس خارج بلادهم.",
  "حذف الحضارة الإسلامية من تاريخ العلم ليس حذف فصل عابر، بل نزع حلقة مركزية من السلسلة التي صنعت العالم الحديث.",
  "التجهيل الممنهج لا يعني منع كل مدرسة، بل يعني تقديم معرفة محدودة تخدم الحاكم، وتُضعف قدرة الأمة على إنتاج نخبة مستقلة وواعية.",
  "الخلل ليس في الاعتراف بفضل علماء أوروبا، بل في احتكار تعريف الاكتشاف، فتُهمّش المقدمات الإسلامية، وتُقدّم النهايات الأوروبية كأنها البداية كلها.",
  "استعادة تاريخ علماء المسلمين ليست حنينًا للماضي، بل بداية لاستعادة الثقة وبناء المستقبل؛ فالأمة التي قدّمت العلم تستطيع أن تُضيف إليه من جديد.",
  "حين يكتب المنتصر التاريخ وحده، تتحول حضارة قدمت العلم قرونًا إلى هامش صغير، وتبدو أوروبا كأنها بداية القصة ونهايتها.",
  "الاقتصاد الاستعماري لم يكن ليبقى بالشعوب، بل بالخدم وأسواق المستعمر؛ لذلك أضعفت الصناعات المحلية، واستُنزفت الموارد، وهيئت الأمة منشغلة بالحاجة.",
  "حين تُهمّش لغة الأمة في التعليم والإدارة، لا تُضعف الكلمات فقط؛ بل تُضرب الذاكرة والهوية، ويُفصل الجيل عن تراثه ومصادر قوته.",
  "الإنصاف في تاريخ العلم يقتضي ألا نختزل السلسلة كلها في آخر اسم وصل إلى الصيغة النهائية. فمن مهّد للفكرة وشرحها وقاسها جزء من القصة لا هامش فيها.",
  "ضرب اللغة ليس أمرًا ثقافيًا ثانويًا؛ إنه ضرب للذاكرة والهوية والمعرفة. فإذا هُمّشت لغة الأمة، انقطع كثير من أبنائها عن تراثهم ومصادر قوتهم.",
  "لسنا ضد الغرب، ولا ننكر فضل علمائه، لكننا نرفض أن يُمحى السابق لتعظيم اللاحق. العدل أن نذكر من لاحظ، ومن فسّر، ومن قاس، ومن طوّر.",
  "في الكيمياء، أسهم جابر بن حيان والمدرسة الجابرية والرازي في تأسيس التجريب المبكر وتقنيات المختبر، من التقطير والتبلور إلى الأدوات والعمليات والتنقية، ثم جاء الأوروبيون ليدفعوا الكيمياء الحديثة على أساس كمي أكثر صرامة. البداية أقدم من الرواية الشائعة.",
  "لم يكن نيوتن أول من عرف أن الأجسام تسقط نحو الأرض، فقد سبق علماء مثل البيروني إلى دراسة الثقل واتجاه الأجسام نحو مركز الأرض، لكن نيوتن جمع بين سقوط الأجسام وحركة الأجرام في قانون رياضي كوني واحد. الإنصاف يقتضي أن يُذكر السابق واللاحق معًا.",
  "لم تكن الحضارة الإسلامية جسرًا صامتًا بين اليونان وأوروبا، بل كانت في مراحل كثيرة أهم مركز عالمي للعلوم والفلك والرياضيات والطب والبصريات والفلسفة والكيمياء والهندسة. كان العالم يأتي إلى بغداد ودمشق والقاهرة وقرطبة وصقلية ليتعلم، وكانت الترجمة ثم التأليف والتجريب أساس النهضة.",
  "فكرة الآلة القابلة للبرمجة لم تبدأ في العصر الصناعي الحديث، فقد صمم بنو موسى أنظمة آلية مبتكرة، وابتكر الجزري آلات وتحكمًا ميكانيكيًا مؤقتًا بالماء والعمل. ثم جاء جوزيف جاكار وباباج والحاسوب الحديث. لا تمحى البدايات لأن الصورة النهائية تغيرت.",
  "لم يكن الاستعمار سبب كل ضعف أصاب العالم الإسلامي، لكنه استغل الضعف وعمّقه. سيطر على الأرض والتعليم واللغة والاقتصاد والذاكرة، فحوّل كثيرًا من الشعوب من أمة تنتج العلم إلى مجتمعات تستهلكه وتُقسم وتُبعد عن الثقة بتاريخها.",
  "في قصة الكاميرا، لم يخترع ابن الهيثم التصوير الحديث، لكنه وضع أهم الأسس العلمية والبصرية التي تقوم عليها الكاميرا، عبر دراسته للضوء والظلال وتكوين الصورة ومسار الضوء. ثم جاء نيبس لتثبيت الصورة، وتطورت تقنيات التصوير الضوئي.",
  "العلم لا يولد دفعة واحدة. قد يبدأ بملاحظة، ثم تفسير، ثم قياس، ثم قانون، ثم تطبيق. لكن المناهج الحديثة كثيرًا ما تختصر هذه السلسلة كلها في آخر اسم وصل إلى الصيغة النهائية، فتختفي البدايات ويُمحى من وضع الأساس.",
  "في الطب، قدم ابن النفيس أول وصف صحيح معروف للدورة الدموية الرئوية، فرفض فكرة الثقوب الخفية في جدار القلب وبين مسار الدم بين القلب والرئتين. ثم جاء هارفي فأثبت بالتجربة والحساب الدورة الدموية العامة في الجسم.",
  "لم تكن قوة الحضارة الإسلامية في ادعاء أن كل العلوم بدأت منها، بل في ثقتها التي جعلتها تأخذ علم اليونان والفرس والهنود والسريان، وتحفظ أسماء أصحابها، ثم تشرحه وتنقده وتصححه وتضيف إليه. كانت الأمانة في النقل عندها جزءًا من الأمانة العلمية.",
  "ناقش ابن الهيثم أن الضوء يحتاج إلى زمن لينتقل، ونقض البيروني أنه أسرع من الصوت، ثم جاء رومر فاستنتج زمنية انتقاله فلكيًا، وتبعه هيغنز وفيزو في الحساب والقياس. هكذا تُكتب تواريخ العلم كاملة، لا باقتطاع مراحله الأولى.",
  "البيت الذي يمنع أبناءه من السؤال لا يحميهم، بل يترك أسئلتهم حتى يجيب عنها الغرباء. علّم ابنك أن يسأل بأدب، وأن يبحث بصدق، وأن يعود إليك من غير خوف.",
  "الحضارة ليست مباني مرتفعة وتقنيات متقدمة فقط؛ بل إنسان يعرف واجبه، ومؤسسة تحفظ الحقوق، وعلم يتحول إلى عمل، وأخلاق تمنع القوة من أن تصبح ظلمًا.",
  "من يملك انتباهك، يستطيع أن يختار لك ما تفكر فيه، حتى إن لم يستطع أن يفرض عليك ما تعتقده. لذلك أصبح حفظ الوقت والانتباه جزءًا من حماية العقل والهوية.",
  "ليست كل فكرة شائعة صحيحة، فقد يصنع التكرار شعورًا زائفًا بأن الرأي المنتشر حقيقة محسومة. فالعاقل لا يقيس صدق الكلام بعدد من يرددونه، بل بقوة دليله وسلامة مصدره.",
  "لا نريد مسلمًا تابعًا لكل صوت، بل صاحب بصيرة يعرف من أين يأخذ، وعلى أي أصل يبني.",
  "لا يكفي أن يعرف المسلم أن دينه حق فحسب، بل يجب أن يفهم لماذا هو حق، وكيف يثبته ويدافع عنه.",
  "من فهم دينه على بصيرة، لم تضره كثرة الأصوات، ولم تخدعه زينة الباطل.",
  "ليست قوة المسلم في كثرة الجدل، بل في صحة الحجة، وعدل النظر، وحسن البيان.",
  "يبدأ الإصلاح من الفرد، ثم الأسرة، ثم الوعي العام. فإذا صلح التصور، وصح العلم، وقوي الخلق، صار المسلم جزءًا من الحل، لا رقمًا جديدًا في قائمة المتعبين.",
  "من المفارقات العجيبة أن بعض الخطابات الغربية تقدم شيخ الإسلام ابن تيمية بوصفه مرجعًا للتطرف، حتى إن دراسة منشورة على موقع الحكومة البريطانية وصفت فئة من أبرز المراجع الفكرية التي يستند إليها التيار السني المتشدد.",
  "السؤال: ما قولكم فيمن جعل مرجعه كتاب الله وسنة نبيه ﷺ الصحيحة، وفهمهما على ما ثبت عن الصحابة والتابعين لهم بإحسان، ولم يقدم قول أحد ولا تعصبًا على الدليل، ورأى اجتهادات العلماء أقوالًا بشرية تُقبل بقدر موافقتها للدليل، وتُرد بقدر مخالفتها له، مع حفظ مكانة العلماء وعدم تقديسهم؟\nالجواب: هذا هو منهج السلف الصالح.",
  "لو كان لا ينكر المنكر إلا من لم يقع فيه، لما أنكر المنكر إلا محمد صلى الله عليه وسلم.\nفمن منا معصوم؟\nوفي الحديث القدسي: إنكم تخطئون بالليل والنهار.",
  "هجرُ العاصي بدلَ إصلاحه لا يفتح له باب التوبة، بل قد يورثه احتقارًا، ويُغلق في وجهه طريق العودة.\n\nوليس كل عاصٍ يُهجر؛ فمن كان يكره ذنبه، ويقبل النصح، فحقّه الصحبة الصالحة والتذكير.\n\nوأما من يجاهر بالمعصية، ويُزيّنها، ويدعو إليها، فذلك الذي تُحذر صحبته.",
  "ليس كل عاصٍ رفيق سوء؛ فقد يذنب المرء وهو يكره ذنبه، وينتظر يدًا تأخذ به إلى التوبة. وإنما رفيق السوء حقًا هو من يهون عليك المعصية، ويزينها لك، ويبعدك عن الله. فالصاحب يُقاس بالأثر: هل ترتقي معه، أم تسقط به؟",
  "غلب على تعليم أجيال سابقة أن يكون الاهتمام بالحفظ أكثر من الفهم والعمل.\n\nوالحفظ بلا فهم يضعف مع الأيام، أما الفهم فيثبت، ويصنع وعيًا وسلوكًا، ويبقى أثره في الناس.\n\nلذلك واجبنا أن نبني جيلًا لا يردد ما يحفظه فقط، بل يفهمه، ويعمل به، وينفع به غيره.",
  "إذا تكررت الصورة المشوهة، فلا يكفي أن ننفيها مرة واحدة. يجب أن تتكرر الحقيقة كذلك.",
  "ما الذي يُستهدف في الشاب؟ وقته، وانتباهه، وصورته عن نفسه، ومرجعيته، وطموحه.",
  "الحلال والحرام لا تصنعهما الدعاية، والعدل لا تحدده الدولة الأقوى.",
  "المسلم المستيقظ لا يصدق كل شائعة، ولا يحول كل خطأ إلى خطة عالمية، ولا يبرئ نفسه من مسؤولية التقصير.",
  "النسوية الغربية لم تستطع تحصيل حقوق المرأة التي حصلت عليها المرأة المسلمة منذ 1400 عام.",
  "نريد مسلمًا يصحو، ثم يفهم، ثم يعمل؛ فاليقظة التي لا تنتج علمًا تتحول إلى غضب، والعلم الذي لا ينتج عملًا يتحول إلى معلومات باردة.",
  "المسلم لا يدافع عن الإسلام برفض العلم، بل بتعلمه، ولا يثبت صدق دينه بإلصاق فيزياء عصره، بل بأن يجمع بين معرفة الخالق وفهم خلقه، وبين أخلاق الوحي ودقة المختبر.",
  "العدو الخارجي لا يعفينا من إصلاح الداخل. وما يحاك ضدنا لا ينجح إلا إذا وجد جهلًا أو ظلمًا أو فراغًا أو انقسامًا يستطيع أن يدخل منه.",
  "الإسلام ليس اسمًا وشعارًا، ولا مجموعة محفوظات منفصلة، ولا طقوسًا تؤدى دون رؤية من الحياة. الإسلام استسلام واعٍ لله، ورؤية للوجود، وميزان للأخلاق، ومنهج يبني الإنسان والأسرة والمجتمع.",
  "من يريد حماية الشباب لا يكتفي بمنعهم من الخطأ؛ يجب أن يعطيهم شيئًا عظيمًا يعيشون له: معرفة بالله، ورسالة أخلاقية، وعملًا نافعًا، ومشروعًا يشعرون أنهم شركاء فيه.",
  "إذا لم يقدم البيت والمسجد والمدرسة للشاب جوابًا عاقلًا، ستقدم له المنصة جوابًا آخر."
];
const feed={GOLD_KARATS:['24','22','21','18','14']};
const app=(()=>{
'use strict';
/**
 * Server adapter for the actual 1.8.21 Hasibat Canvas image generator.
 * Coordinates, colors, formatNumber, readableResult, row order, awareness
 * wrapping and output dimensions are carried over from assets/share-results.js
 * and assets/index.html of the signed Hasibat 1.8.21 APK.
 * No separate image template and no altered exchange-rate arithmetic.
 */


const RATE_META='https://dallalna-telegram-bridge.vercel.app/api/rates-preview?mode=metadata';
const LOGO='https://hasibat-al-lira-apk.vercel.app/assets/hasibat-icon-20261108.png';
const AR_FONT='https://raw.githubusercontent.com/google/fonts/main/ofl/notokufiarabic/NotoKufiArabic%5Bwght%5D.ttf';
let initialized=null,logoPromise=null;
function requireValid(ok,reason){if(!ok)throw new Error(reason)}
function asNumber(v){const x=Number(String(v).replace(/,/g,''));if(!Number.isFinite(x)||x<=0)throw new Error('Invalid published exchange rate');return x}
function mid(a,b){return (asNumber(a)+asNumber(b))/2}
function formatNumber(n,key){
  if(n===null||!Number.isFinite(n)||n<0)return '—';
  const digits=key==='old'?2:key==='new'?4:6;
  return n.toLocaleString('en-US',{maximumFractionDigits:digits,minimumFractionDigits:0});
}
function readableResult(n,key){
  if(n===null||!Number.isFinite(n)||n<0)return {main:'—',precise:''};
  const maxDecimals=n>0&&n<1?Math.min(12,Math.max(4,Math.ceil(-Math.log10(n))+2)):2;
  let main=n.toLocaleString('en-US',{maximumFractionDigits:maxDecimals,minimumFractionDigits:0});
  if(n>0&&Number(main.replace(/,/g,''))===0)main=n.toPrecision(3);
  let original=formatNumber(n,key);
  if(n>0&&Number(original.replace(/,/g,''))===0)
    original=n<1e-12?n.toExponential(3):n.toLocaleString('en-US',{maximumFractionDigits:12});
  return {main,precise:original===main?'':original};
}
function timeLabel(date){
  return new Intl.DateTimeFormat('ar-SY-u-nu-latn',{
    day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',
    hour12:false,timeZone:'Asia/Damascus'
  }).format(date);
}
async function freshRates(){
  const r=await fetch(RATE_META,{headers:{'accept':'application/json','cache-control':'no-cache'},cache:'no-store',signal:AbortSignal.timeout(13000)});
  requireValid(r.ok,'Hasibat feed unavailable HTTP '+r.status);
  const j=await r.json();
  requireValid(j.ok===true&&Array.isArray(j.rows)&&j.rows.length>=3,'Hasibat feed has an unexpected schema');
  const age=Number(j.ageSeconds);
  requireValid(Number.isFinite(age)&&age>=0&&age<=900,'Exchange rates exceed 15 minutes; do not publish stale quotes');
  const index=new Map(j.rows.map(x=>[String(x.code).toUpperCase(),x]));
  for(const k of ['USD','EUR','TRY'])requireValid(index.has(k),'Rate not available: '+k);
  const usd=mid(index.get('USD').buyNew,index.get('USD').sellNew);
  const eur=mid(index.get('EUR').buyNew,index.get('EUR').sellNew);
  const trY=mid(index.get('TRY').buyNew,index.get('TRY').sellNew);
  requireValid(usd>0&&eur>0&&trY>0,'Nonpositive exchange rate');
  return {usd,eur,trY,ageSeconds:age,checkedAt:new Date(Date.now()-age*1000)};
}
function makeSnapshot(rates,awarenessText,when=new Date()){
  requireValid(messages.includes(awarenessText),'Awareness text must belong to the exact 53 supplied messages');
  const amount=1,sypNew=rates.usd;
  const numbers={new:sypNew,old:sypNew*100,usd:amount,try:sypNew/rates.trY,eur:sypNew/rates.eur};
  const code={new:'SYP NEW',old:'SYP OLD',try:'TRY',usd:'USD',eur:'EUR'};
  const labels={new:'الليرة السورية الجديدة',old:'الليرة السورية القديمة',try:'الليرة التركية',usd:'الدولار الأمريكي',eur:'اليورو الأوروبي'};
  return {amount,selected:'usd',inputCode:'USD',inputLabel:labels.usd,
    createdAt:timeLabel(when),checkedAt:timeLabel(rates.checkedAt),stale:rates.ageSeconds>1800,
    awareness:{text:awarenessText},
    results:['new','old','usd','try','eur'].map(key=>{
      const {main,precise}=readableResult(numbers[key],key);
      return {key,code:code[key],title:labels[key],value:main,exact:precise||main}
    })};
}

async function prepareAssets(){
 if(!initialized) initialized=Promise.resolve().then(()=>{if(!GlobalFonts.register(assets.read('font.ttf'),'HasibatArabic'))throw Error('approved font unavailable');});
 return initialized;
}
async function appLogo(){
 if(!logoPromise)logoPromise=Promise.resolve().then(()=>loadImage(assets.read('app-logo.png')));
 return logoPromise;
}
function wrapAwareness(ctx,text,maxWidth,fontSize){
  ctx.save();ctx.font='700 '+fontSize+'px HasibatArabic, Tahoma, Arial, sans-serif';
  const lines=[];
  for(const paragraph of String(text).split(/\r?\n/)){
    const words=paragraph.trim().split(/\s+/).filter(Boolean);
    if(!words.length){lines.push('');continue;}
    let line='';
    for(const word of words){
      const attempt=line?line+' '+word:word;
      if(line&&ctx.measureText(attempt).width>maxWidth){lines.push(line);line=word}
      else line=attempt;
    }
    if(line)lines.push(line);
  }
  ctx.restore();return lines;
}
function contextText(ctx,text,x,y,size,color,weight,align,maxWidth){
  ctx.save();ctx.direction=align==='left'?'ltr':'rtl';
  ctx.textAlign=align||'right';ctx.textBaseline='middle';
  ctx.fillStyle=color;
  ctx.font=(weight||700)+' '+size+'px HasibatArabic, Tahoma, Arial, sans-serif';
  if(maxWidth)ctx.fillText(String(text),x,y,maxWidth);else ctx.fillText(String(text),x,y);
  ctx.restore();
}
function rounded(ctx,x,y,w,h,r){
  ctx.beginPath();
  if(typeof ctx.roundRect==='function')ctx.roundRect(x,y,w,h,r);
  else{
    ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
    ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+r);ctx.closePath();
  }
}
async function generatePng(snapshot,omitLogo=false){
  await prepareAssets();
  const W=1080,canvas=createCanvas(W,1);
  const measure=canvas.getContext('2d');
  requireValid(measure,'Canvas 2D unavailable');
  requireValid(snapshot.awareness&&messages.includes(snapshot.awareness.text),'Invalid awareness message');
  const messageFontSize=24,messageLineHeight=34;
  const messageLines=wrapAwareness(measure,snapshot.awareness.text,794,messageFontSize);
  const messageBoxHeight=Math.max(90,57+messageLines.length*messageLineHeight);
  const H=1690+Math.max(0,snapshot.results.length-5)*156+Math.max(0,messageBoxHeight-90);
  canvas.height=H;
  const ctx=canvas.getContext('2d');
  const bg=ctx.createLinearGradient(0,0,W,H);
  bg.addColorStop(0,'#071b15');bg.addColorStop(.55,'#123d2b');bg.addColorStop(1,'#06150f');
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  for(let i=0;i<5;i++){ctx.beginPath();ctx.arc(1080,0,140+i*82,0,Math.PI*2);ctx.strokeStyle='rgba(237,202,120,'+(0.13-i*.019)+')';ctx.lineWidth=2;ctx.stroke()}
  rounded(ctx,38,35,1004,H-70,34);ctx.strokeStyle='#a78c55';ctx.lineWidth=2;ctx.stroke();
  rounded(ctx,54,51,972,H-102,28);ctx.strokeStyle='rgba(255,227,154,0.24)';ctx.lineWidth=1;ctx.stroke();
  ctx.beginPath();ctx.arc(540,136,44,0,Math.PI*2);ctx.fillStyle='#d9b86a';ctx.fill();
  contextText(ctx,'ل',540,138,48,'#0b2b1f',900,'center');
  const logo=omitLogo?null:await appLogo();
  if(logo){rounded(ctx,495,90,90,90,19);ctx.save();ctx.clip();ctx.drawImage(logo,495,90,90,90);ctx.restore()}
  contextText(ctx,'حاسبة الليرة السورية',540,218,49,'#fff8e6',900,'center');
  contextText(ctx,'نتائج تحويل العملات',540,273,26,'#e9d094',700,'center');
  ctx.fillStyle='#c8a65c';ctx.fillRect(120,311,840,2);
  rounded(ctx,100,345,880,159,20);
  const band=ctx.createLinearGradient(120,350,980,504);
  band.addColorStop(0,'#224a32');band.addColorStop(1,'#143527');
  ctx.fillStyle=band;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#bd9e61';ctx.stroke();
  contextText(ctx,'المبلغ المدخل',940,385,27,'#f7e0a4',750,'right');
  contextText(ctx,snapshot.inputLabel+'  ·  '+snapshot.inputCode,940,454,28,'#fff7e8',700,'right');
  contextText(ctx,formatNumber(snapshot.amount,snapshot.selected),135,443,56,'#ffffff',900,'left',455);
  contextText(ctx,'القيم المحوّلة',940,552,30,'#ffe2a0',850,'right');
  let y=584;
  for(const r of snapshot.results){
    const active=r.key===snapshot.selected;
    rounded(ctx,100,y,880,145,21);
    ctx.fillStyle=active?'#224d36':(y%2?'#123528':'#143c2c');ctx.fill();
    ctx.lineWidth=active?3:1.4;ctx.strokeStyle=active?'#efd38d':'#54755a';ctx.stroke();
    rounded(ctx,830,y+18,119,42,20);ctx.fillStyle='#463b22';ctx.fill();
    contextText(ctx,r.code,889,y+41,20,'#ffe4a1',800,'center');
    contextText(ctx,r.title,795,y+51,27,'#fffaf0',800,'right');
    contextText(ctx,r.value,135,y+101,42,'#ffffff',900,'left',575);
    if(r.exact!==r.value)contextText(ctx,'القيمة الدقيقة: '+r.exact,135,y+131,17,'#c9ddd2',600,'left',650);
    contextText(ctx,active?'العملة المختارة':'سعر التحويل الوسطي',942,y+108,19,'#e2eadd',650,'right');
    y+=156;
  }
  ctx.fillStyle='#bf9d55';ctx.fillRect(110,y+18,860,2);
  contextText(ctx,'وقت إنشاء الصورة: '+snapshot.createdAt,947,y+48,23,'#fff4d8',750,'right');
  contextText(ctx,'آخر تحديث ناجح للأسعار: '+snapshot.checkedAt,947,y+88,19,'#cbdccc',650,'right');
  contextText(ctx,snapshot.stale?'أسعار محفوظة — قد تكون غير محدثة':'أسعار متاحة وقت إنشاء الصورة',947,y+126,20,snapshot.stale?'#ffd08a':'#cde9d3',750,'right');
  rounded(ctx,101,y+153,879,messageBoxHeight,17);
  ctx.fillStyle='#15442e';ctx.fill();ctx.strokeStyle='#c7a662';ctx.lineWidth=1;ctx.stroke();
  contextText(ctx,'رسالة نافعة',941,y+179,19,'#e9c67c',800,'right');
  for(let i=0;i<messageLines.length;i++)
    contextText(ctx,messageLines[i],940,y+153+62+i*messageLineHeight,messageFontSize,'#ffffff',700,'right',799);
  // Paint small metadata after all cards: some font engines omit these labels
  // if previously drawn between translucent card layers.
  contextText(ctx,'المبلغ المدخل',938,383,27,'#ffe6a5',800,'right');
  contextText(ctx,'القيم المحوّلة',938,549,29,'#ffe6a5',800,'right');
  snapshot.results.forEach((r,i)=>contextText(ctx,r.key===snapshot.selected?'العملة المختارة':'سعر التحويل الوسطي',940,584+i*156+111,21,'#e8eedd',800,'right'));
  contextText(ctx,'وقت إنشاء الصورة: '+snapshot.createdAt,946,y+48,24,'#fff9e5',800,'right');
  contextText(ctx,'آخر تحديث ناجح للأسعار: '+snapshot.checkedAt,946,y+88,22,'#e4f2dc',800,'right');
  contextText(ctx,snapshot.stale?'أسعار محفوظة — قد تكون غير محدثة':'أسعار متاحة وقت إنشاء الصورة',946,y+125,20,'#cde9d3',800,'right');
  const output=canvas.toBuffer('image/png');
  requireValid(Buffer.isBuffer(output)&&output.length>20000&&output.subarray(0,8).toString('hex')==='89504e470d0a1a0a','PNG export invalid');
  requireValid(output.readUInt32BE(16)===W&&output.readUInt32BE(20)===H,'PNG dimensions invalid');
  return {buffer:output,width:W,height:H};
}
return {messages,formatNumber,readableResult,timeLabel,freshRates,makeSnapshot,generatePng};

})();
const price=(()=>{
'use strict';
/**
 * A native Node Canvas port of the application's share-prices.js from
 * Hasibat v1.8.23 (same 1080px dimensions, gradients, cards, labels, 53 tips).
 * Independent input validation is in assets-feed.js; no new pricing formulas.
 */




const LOGO='https://hasibat-al-lira-apk.vercel.app/assets/hasibat-icon-20261108.png';
const AR_FONT='https://raw.githubusercontent.com/google/fonts/main/ofl/notokufiarabic/NotoKufiArabic%5Bwght%5D.ttf';
let initialized,logoPromise;
function valid(n){return Number.isFinite(n)&&n>0}
function format(n,d=2){return Number(n).toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:0})}

async function setupFont(){
 if(!initialized)initialized=Promise.resolve().then(()=>{if(!GlobalFonts.register(assets.read('font.ttf'),'HasibatArabic'))throw Error('approved font unavailable');});
 return initialized;
}
async function appLogo(){
 if(!logoPromise)logoPromise=Promise.resolve().then(()=>loadImage(assets.read('app-logo.png')));
 return logoPromise;
}
function rounded(ctx,x,y,w,h,r){
 ctx.beginPath();
 if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);
 else{
  ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
  ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+r);ctx.closePath();
 }
}
function text(ctx,value,x,y,size,color,weight,align='right',maxWidth){
 ctx.save();ctx.direction='ltr';ctx.textAlign=align;
 ctx.textBaseline='middle';ctx.fillStyle=color;
 // Render without maxWidth: napi Canvas occasionally omits RTL strings
 // or paints corrupted oversized glyphs when measuring/re-fitting Arabic.
 const safeWeight=Math.min(900,Math.max(400,Math.round((weight||700)/100)*100));
 ctx.font=safeWeight+' '+size+'px HasibatArabic,Tahoma,Arial,sans-serif';
 ctx.fillText(String(value),x,y);
 ctx.restore();
}
function wrap(ctx,value,maxWidth,size){
 const lines=[];ctx.save();ctx.font='700 '+size+'px HasibatArabic,Tahoma,Arial,sans-serif';
 for(const para of String(value).split(/\r?\n/)){
  const words=para.trim().split(/\s+/).filter(Boolean);
  if(!words.length){lines.push('');continue}
  let current='';
  for(const word of words){
   const next=current?current+' '+word:word;
   if(current&&ctx.measureText(next).width>maxWidth){lines.push(current);current=word}
   else current=next;
  }
  if(current)lines.push(current);
 }
 ctx.restore();return lines;
}
function snapshotGold(data,tip,now=new Date()){
 if(!app.messages.includes(tip))throw Error('Unapproved owner tip');
 return {kind:'gold',title:'أسعار الذهب في سوريا',
  subtitle:'سعر الغرام الواحد · شراء ومبيع دون مصنعية',
  created:app.timeLabel(now),updated:app.timeLabel(new Date(data.checkedAt)),
  source:'أسعار الذهب المعتمدة في حاسبة الليرة',stale:false,awareness:{text:tip},
  rows:feed.GOLD_KARATS.map(k=>({
   key:k,title:'عيار '+k,tag:k+'K',
   buy:data['g'+k].sypBuy,sell:data['g'+k].sypSell,
   usdBuy:data['g'+k].usdBuy,usdSell:data['g'+k].usdSell
  })),
  footnote:'الأسعار استرشادية للغرام وقد تختلف حسب المدينة والمصنعية.'
 }
}
function snapshotFuel(data,usdSell,tip,now=new Date()){
 if(!app.messages.includes(tip))throw Error('Unapproved owner tip');
 if(!valid(usdSell))throw Error('Cannot convert actual Syrian fuel prices to USD without current USD quote');
 return {kind:'fuel',title:'أسعار المحروقات في سوريا',
 subtitle:'بنزين 95 و90 · مازوت · الغاز المنزلي',
 created:app.timeLabel(now),updated:app.timeLabel(new Date(data.checkedAt)),
 source:data.source==='https://sp-today.com/energy'?'SP Today':'SYPNow (احتياطي)',
 sourceUpdated:data.sourceUpdatedAt,stale:data.stale,awareness:{text:tip},
 rows:data.rows.map(row=>({
  title:row.label,tag:row.id==='lpg10kg'?'10 KG':row.id==='diesel'?'DIESEL':row.id==='gasoline95'?'95':'90',
  unit:row.unit,syp:row.newSyp,old:row.newSyp*100,usd:row.newSyp/usdSell
 })),
 footnote:data.stale?'تنبيه: تاريخ السعر قديم أو غير مؤكّد؛ ليست أسعارًا لحظية.':'تاريخ المصدر يحدد سريان الأسعار؛ الدولار قيمة تقريبية.'
 }
}
async function render(snapshot){
 if(!['gold','fuel'].includes(snapshot?.kind))throw Error('Unexpected renderer mode');
 if(!app.messages.includes(snapshot?.awareness?.text))throw Error('Unknown owner awareness text');
 await setupFont();
 const canvas=createCanvas(1080,1);
 const measure=canvas.getContext('2d');
 const messageLines=wrap(measure,snapshot.awareness.text,792,23),lineHeight=34;
 const boxH=Math.max(90,57+messageLines.length*lineHeight);
 const rowH=snapshot.kind==='gold'?212:199;
 const begin=401,end=begin+snapshot.rows.length*rowH,H=end+346+boxH;
 canvas.height=H;
 const ctx=canvas.getContext('2d');
 const bg=ctx.createLinearGradient(0,0,0,H);
 bg.addColorStop(0,'#081f17');bg.addColorStop(.56,'#143e2c');bg.addColorStop(1,'#061b12');
 ctx.fillStyle=bg;ctx.fillRect(0,0,1080,H);
 for(let i=0;i<5;i++){ctx.beginPath();ctx.arc(1080,0,140+i*80,0,Math.PI*2);
  ctx.strokeStyle='rgba(237,205,123,'+(0.12-i*.017)+')';ctx.lineWidth=2;ctx.stroke()}
 rounded(ctx,37,31,1006,H-62,33);ctx.strokeStyle='#a58b51';ctx.lineWidth=2;ctx.stroke();
 rounded(ctx,55,49,970,H-99,27);ctx.strokeStyle='rgba(255,228,151,.27)';ctx.lineWidth=1;ctx.stroke();
 ctx.beginPath();ctx.arc(540,125,43,0,Math.PI*2);ctx.fillStyle='#d6b567';ctx.fill();
 text(ctx,'ل',540,127,47,'#0c3022',900,'center');
 const logo=await appLogo();
 if(logo){rounded(ctx,495,80,90,90,19);ctx.save();ctx.clip();ctx.drawImage(logo,495,80,90,90);ctx.restore()}
 text(ctx,'حاسبة الليرة السورية',540,204,49,'#fff7e7',900,'center');
 text(ctx,snapshot.title,540,262,34,'#f0d28d',800,'center');
 text(ctx,snapshot.subtitle,540,306,23,'#d4e4d8',750,'center',920);
 ctx.fillStyle='#c8a45d';ctx.fillRect(112,345,856,2);
 text(ctx,'أسعار موثقة من التطبيق · تاريخ الإنشاء في أسفل الصورة',942,378,20,'#f5dc9e',700,'right');
 snapshot.rows.forEach((r,index)=>{
  const y=begin+index*rowH;
  rounded(ctx,95,y,889,rowH-13,23);ctx.fillStyle=index%2===0?'#174331':'#103a2b';ctx.fill();
  ctx.lineWidth=1.5;ctx.strokeStyle='#6c8b69';ctx.stroke();
  rounded(ctx,836,y+18,119,39,17);ctx.fillStyle='#493c22';ctx.fill();
  text(ctx,r.tag,895,y+40,19,'#ffe2a0',800,'center');
  text(ctx,r.title,803,y+45,29,'#ffffff',850,'right',610);
  if(snapshot.kind==='gold'){
   text(ctx,'الليرة السورية الجديدة',801,y+88,18,'#e6eedb',650,'right');
   text(ctx,'شراء: '+format(r.buy,2)+'  |  مبيع: '+format(r.sell,2),801,y+122,27,'#fef8ea',850,'right',700);
   text(ctx,'بالدولار · شراء: $'+format(r.usdBuy,2)+'  |  مبيع: $'+format(r.usdSell,2),801,y+169,22,'#deeadc',700,'right',710);
  }else{
   text(ctx,'لكل '+r.unit,801,y+86,19,'#e1eedd',650,'right');
   text(ctx,format(r.syp,2)+' ل.س جديدة',800,y+130,37,'#ffffff',900,'right',710);
   const usd=valid(r.usd)?'$'+format(r.usd,2)+' تقريبي':'دولار غير متاح';
   text(ctx,format(r.old,2)+' ل.س قديمة  ·  '+usd,800,y+172,20,'#dfe8dc',700,'right',710);
  }
 });
 const base=end+21;ctx.fillStyle='#c9a45e';ctx.fillRect(105,base,869,2);
 const lines=['وقت إنشاء الصورة: '+snapshot.created,
  'آخر تحديث ناجح للبيانات: '+snapshot.updated,
  ...(snapshot.kind==='fuel'?['تاريخ أسعار المحروقات المنشورة: '+snapshot.sourceUpdated]:[]),
  'مصدر الأسعار: '+snapshot.source,
  snapshot.stale?'تنبيه: بيانات محفوظة أو غير حديثة، وليست سعرًا لحظيًا.':'الأسعار المتاحة وقت إنشاء الصورة'];
 lines.forEach((line,i)=>text(ctx,line,947,base+33+i*34,i===0?21:19,
   i===0?'#fff5d7':'#d6ead8',750,'right',820));
 const messageTop=base+195;
 rounded(ctx,97,messageTop,887,boxH,17);ctx.fillStyle='#16462f';ctx.fill();
 ctx.strokeStyle='#c5a666';ctx.lineWidth=1.4;ctx.stroke();
 text(ctx,'رسالة نافعة',944,messageTop+27,19,'#ead08f',850,'right');
 messageLines.forEach((line,i)=>text(ctx,line,938,messageTop+61+i*lineHeight,23,'#ffffff',700,'right',800));
 const noteY=messageTop+boxH+30;
 text(ctx,snapshot.footnote,943,noteY,17,'#dfebd9',650,'right',817);
 const output=canvas.toBuffer('image/png');
 if(output.length<30000||output.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')
  throw Error('Failed to render original Hasibat price PNG');
 if(output.readUInt32BE(16)!==1080||output.readUInt32BE(20)!==H)throw Error('Unexpected PNG dimensions');
 return {buffer:output,width:1080,height:H};
}
return {render,snapshotGold,snapshotFuel,wrap};

})();
const owner='https://hasibat-web-pilot.hasibat-al-lira-services.workers.dev';
const allowed={fx:'currency',gold:'gold',fuel:'fuel'};
const src={currency:'https://sp-today.com/currencies',gold:'https://sp-today.com/gold',fuel:'https://sp-today.com/energy'};
const ages={currency:15*60000,gold:90*60000,fuel:7*86400000};
const maxBytes=48000;
const time=new Intl.DateTimeFormat('en',{timeZone:'Asia/Damascus',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=new Intl.DateTimeFormat('ar-SY',{timeZone:'Asia/Damascus',dateStyle:'short',timeStyle:'medium'});
const codes=['USD','EUR','TRY'],karats=['24K','22K','21K','18K','14K'],products=['gasoline95','gasoline90','diesel','lpg10kg'];
const n=(b,s,min,max)=>Number.isFinite(b)&&Number.isFinite(s)&&b>=min&&s>=b&&s<=max;
const timestamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const check=(ok,label)=>{if(!ok)throw Error(label);};
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function slotKinds(t,now){
 if(!Number.isFinite(t)||now<t||now-t>90_000)return [];
 const [h,m]=time.format(t).split(':').map(Number);
 if(![0,5,10,15,20].includes(m))return [];
 return [7,11,15,19].includes(h)?['fx']:h===9?['gold','fuel']:[];
}
export function validate(d,k,now){
 const rows=d?.rows,t=timestamp(d?.sourceUpdatedAt);
 check(d?.kind===k&&d.provider==='SP Today'&&d.source===src[k]&&d.publishable===true&&d.sourceUnit==='SYP_NEW'&&d.oldPerNew===100,'canonical-contract');
 check(Number.isFinite(t)&&t<=now&&now-t<ages[k],'stale-or-future');
 const select=(keys,key,valid)=>{
  check(rows.length===keys.length,'wrong-row-count');
  return keys.map(id=>{const filtered=rows.filter(r=>r?.[key]===id);check(filtered.length===1&&valid(filtered[0]),'invalid-row');return filtered[0];});
 };
 check(Array.isArray(rows),'missing-rows');
 let sorted;
 const exactOldest=values=>{const times=values.map(timestamp);check(times.every(x=>Number.isFinite(x)&&x<=now)&&Math.min(...times)===t,'timestamp-mismatch');};
 if(k==='currency'){
  check(d.market==='damascus','wrong-market');
  sorted=select(codes,'code',q=>n(q.buyNew,q.sellNew,q.code==='TRY'?.1:10,200000));
  exactOldest(sorted.map(q=>q.sourceUpdatedAt));
 }else if(k==='gold'){
  check(Math.floor((now+10800000)/86400000)===Math.floor((t+10800000)/86400000),'stale-or-future');
  check(d.market==='damascus','wrong-market');
  sorted=select(karats,'karat',q=>n(q.sypBuy,q.sypSell,500,2e6)&&n(q.usdBuy,q.usdSell,1,20000)&&q.sourceTimes?.length===2);
  exactOldest(sorted.flatMap(q=>q.sourceTimes));
 }else{
  check(/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(d.sourceDate),'fuel-date');
  const local=new Date(t+10800000);const [d1,m,y]=d.sourceDate.split('/').map(Number);
  check(local.getUTCDate()===d1&&local.getUTCMonth()+1===m&&local.getUTCFullYear()===y,'fuel-date');
  sorted=select(products,'id',q=>n(q.newSyp,q.newSyp,10,20000));
  check(sorted[0].newSyp>=sorted[1].newSyp&&sorted[3].newSyp>sorted[2].newSyp,'fuel-value-order');
 }
 return {...d,rows:sorted,asOf:t,validUntil:t+ages[k]};
}
async function readBoundedJson(response){
 const reader=response.body.getReader(), chunks=[];
 let length=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   length+=value.byteLength;
   if(length>maxBytes){await reader.cancel();throw Error('payload-bound');}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export async function readFeed(k,{fetcher=fetch,clock=Date.now,observe=()=>{}}={}){
 let response;
 try{
  response=await fetcher(owner+'/api/original-prices/'+k,{redirect:'error',headers:{accept:'application/json'},signal:AbortSignal.timeout(9000)});
 }catch(e){observe(k,'source_fetch_failed',null);throw e;}
 if(!response.body||!response.headers.get('content-type')?.includes('application/json')){
  await response.body?.cancel();observe(k,'source_response_invalid',null);
  if(response.status===503)return null;
  throw Error('source-response');
 }
 let data;
 try{data=await readBoundedJson(response);}catch(e){observe(k,'source_response_invalid',null);throw e;}
 const at=timestamp(data?.sourceUpdatedAt);
 const sourceTime=Number.isFinite(at)?new Date(at).toISOString():null;
 if(!response.ok){
  const stale=[data?.reason,data?.error,data?.code].includes('canonical_source_stale');
  observe(k,stale?'source_stale':'source_unavailable',sourceTime);
  if(response.status===503)return null;
  throw Error('source-response');
 }
 let validated;
 try{validated=validate(data,k,clock());}
 catch(e){observe(k,e.message==='stale-or-future'?'source_time_rejected':'source_data_rejected',sourceTime);throw e;}
 observe(k,'source_verified',sourceTime);
 return validated;
}
const contentLabel={fx:'💱 أسعار الصرف',gold:'🪙 أسعار الذهب',fuel:'⛽ أسعار المحروقات'};
const labels={gasoline95:['بنزين 95','لتر'],gasoline90:['بنزين 90','لتر'],diesel:['مازوت','لتر'],lpg10kg:['غاز منزلي','أسطوانة (10 كغ)']};
const labelTag={fx:'أسعار_العملات',gold:'أسعار_الذهب',fuel:'أسعار_المحروقات'};
const midpoint=q=>(q.buyNew+q.sellNew)/2;
export function verifyPng(bytes){
 return Buffer.isBuffer(bytes)&&bytes.length>=40000&&bytes.length<=1500000&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.subarray(12,16).toString('ascii')==='IHDR'&&bytes.readUInt32BE(16)===1080&&bytes.readUInt32BE(20)>=1400&&bytes.readUInt32BE(20)<=2600&&bytes.subarray(-12).toString('hex')==='0000000049454e44ae426082';
}
export async function makeAsset({kind,data,currency,now=Date.now(),tipIndex=0}){
 const d=validate(data,allowed[kind],now);
 const tip=app.messages[tipIndex];
 check(app.messages.length===53&&typeof tip==='string','original-tip');
 const when=new Date(now);let result, expires=d.validUntil;
 if(kind==='fx'){
  const [u,e,t]=d.rows;runnable(d);
  result={buffer:await renderOriginalFx({rates:{usdBuy:u.buyNew,usdSell:u.sellNew,eurBuy:e.buyNew,eurSell:e.sellNew,tryBuy:t.buyNew,trySell:t.sellNew,checkedAt:d.asOf},tipIndex})};
 }else if(kind==='gold'){
  result=await price.render(price.snapshotGold({checkedAt:d.asOf,...Object.fromEntries(d.rows.map(q=>['g'+q.karat.slice(0,-1),q]))},tip,when));
 }else{
  const fx=validate(currency,'currency',now);
  expires=Math.min(expires,fx.validUntil);
  const rows=d.rows.map(r=>({id:r.id,label:labels[r.id][0],unit:labels[r.id][1],newSyp:r.newSyp}));
  result=await price.render(price.snapshotFuel({checkedAt:now,source:d.source,sourceUpdatedAt:d.sourceDate,stale:false,rows},fx.rows[0].sellNew,tip,when));
 }
 check(verifyPng(result.buffer),'invalid-original-card');
 const caption=[contentLabel[kind]+' — حاسبة الليرة السورية',kind==='fuel'?'تاريخ نشرة المصدر: '+d.sourceDate:'آخر تحديث للمصدر: '+stamp.format(d.asOf)+' (توقيت دمشق)',' #'+labelTag[kind]+' #حاسبة_الليرة'].join('\n').trim();
 return {verified:true,...(kind==='fx'?{engine:'hasibat-apk-share-results'}:{}),bytes:result.buffer,sha256:digest(result.buffer),asOf:new Date(d.asOf).toISOString(),validUntil:new Date(expires).toISOString(),caption};
}
function runnable(d){check(d.rows.length===3,'missing-conversion-row');}
export async function renderApprovedPrice(kind,{fetcher=fetch,clock=Date.now,observe=()=>{}}={}){
 if(!Object.hasOwn(allowed,kind))throw Error('invalid_kind');
 const data=await readFeed(allowed[kind],{fetcher,clock,observe});
 if(!data)return null;
 let currency;
 if(kind==='fuel'){currency=await readFeed('currency',{fetcher,clock,observe});if(!currency)return null;}
 observe(kind,'render_started',new Date(data.asOf).toISOString());
 let a;
 try{
  if(kind!=='fx')await acquireAssets(fetcher);
  a=await makeAsset({kind,data,currency,now:clock(),tipIndex:Math.floor(clock()/86400000)%53});
 }catch(e){observe(kind,e.message==='invalid-original-card'?'image_verification_failed':'render_failed',new Date(data.asOf).toISOString());if(kind==='fx'){const m=String(e?.message||'');const type=/target.*closed|browser.*closed/i.test(m)?'browser_closed':/Timeout|timed out/i.test(m)?'browser_timeout':/cannot launch|failed to launch|shared libraries/i.test(m)?'browser_launch':/^(hasibat_[a-z_]+|invalid-original-card)$/.test(m)?m:'other';console.info(JSON.stringify({job:'hasibat-card',kind:'fx',stage:'failure_detail',type}));}throw e;}
 if(Date.parse(a.validUntil)<=clock()){observe(kind,'expired_before_return',a.asOf);return null;}
 return a;
}