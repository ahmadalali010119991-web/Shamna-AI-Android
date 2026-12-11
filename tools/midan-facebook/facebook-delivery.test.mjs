import test from 'node:test';
import assert from 'node:assert/strict';
import {route,validImage,woopBody,bufferMutation,submit,reconcile,IDS,DeliveryError} from './facebook-delivery.mjs';
const img='https://midan-archive.midan-khabar.workers.dev/media/final-cards/'+'a'.repeat(64)+'.jpg';
const j={messageId:'4104',confirmed:true,text:'خبر تجريبي',kind:'news',priority:'normal',images:[]};
test('ordinary text goes to Woop',()=>assert.equal(route(j),'woop'));
test('urgent goes to Buffer only when local allocation permits',()=>{assert.equal(route({...j,priority:'urgent'}),'buffer');assert.equal(route({...j,priority:'urgent'},false),'woop')});
test('rates and awareness prefer Buffer',()=>{assert.equal(route({...j,kind:'rates'}),'buffer');assert.equal(route({...j,kind:'awareness'}),'buffer')});
test('videos are manual',()=>{assert.equal(route({...j,hasVideo:true}),'manual_video');assert.equal(route({...j,mediaKind:'mixed'}),'manual_video')});
test('unconfirmed and empty news held',()=>{assert.equal(route({...j,confirmed:false}),'hold');assert.equal(route({...j,text:''}),'hold')});
test('photos required and restricted to branded archive',()=>{assert.equal(route({...j,imageExpected:true}),'hold');assert.equal(route({...j,imageExpected:true,images:[img]}),'woop');assert.equal(route({...j,images:['https://example.com/image.jpg']}),'hold');assert.equal(validImage(img+'?x=1'),false)});
test('Woop album is one post, automatic cleanup',()=>{const p=woopBody(j,['a','b']);assert.equal(p.content.length,1);assert.equal(p.content[0].media.length,2);assert.equal(p.autoDeleteMediaAfterPublish,true);assert.equal(p.socialAccounts[0].socialAccountId,IDS.woop)});
test('Buffer immediate with escaped text and one post',()=>{const s=bufferMutation({...j,text:'"x"\\n'},['asset']);assert.match(s,/mode:shareNow/);assert.match(s,/schedulingType:automatic/);assert.match(s,/assets:\[/);assert.match(s,/\\\"x\\\"/)});
test('Woop acceptance is not publication',async()=>{const r=await submit(j,'woop',['asset'],{WOOPSOCIAL_API_KEY:'fake'},async()=>new Response(JSON.stringify({id:'job1',socialAccountPosts:[{socialAccountId:IDS.woop,deliveryStatus:'NOT_STARTED'}]})));assert.equal(r.state,'submitted')});
test('ambiguous timeout must not be blindly retried',async()=>{await assert.rejects(submit(j,'woop',['asset'],{WOOPSOCIAL_API_KEY:'fake'},async()=>{throw Error('timeout')}),e=>e instanceof DeliveryError&&e.kind==='unknown')});
test('rate limit distinguished',async()=>{await assert.rejects(submit(j,'buffer',['asset'],{BUFFER_API_KEY:'fake'},async()=>new Response('',{status:429})),e=>e.kind==='rate_limited')});
test('Buffer sent is publication',async()=>{const r=await submit(j,'buffer',['asset'],{BUFFER_API_KEY:'fake'},async()=>new Response(JSON.stringify({data:{createPost:{post:{id:'b1',status:'sent'}}}})));assert.equal(r.state,'published')});
test('reconciliation follows provider receipt only',async()=>{const r=await reconcile('woop','job1',{WOOPSOCIAL_API_KEY:'fake'},async()=>new Response(JSON.stringify({socialAccountPosts:[{socialAccountId:IDS.woop,deliveryStatus:'PUBLISHED',externalPostUrl:'https://facebook.com/example'}]})));assert.equal(r.state,'published')});

test('scheduled photos can only match their confirmed message and type',()=>{const image='https://publisher.internal/internal/facebook-scheduled-photo/4104';assert.equal(route({...j,kind:'rates',imageExpected:true,images:[image]}),'buffer');assert.equal(route({...j,kind:'awareness',images:[image]}),'buffer');assert.equal(route({...j,kind:'news',images:[image]}),'hold');assert.equal(route({...j,kind:'rates',messageId:'4105',images:[image]}),'hold');assert.equal(validImage(image+'?x=1'),false)});
test('Buffer verification draft cannot publish immediately',()=>{const m=bufferMutation(j,['asset'],true);assert.match(m,/mode:addToQueue,saveToDraft:true/);assert.doesNotMatch(m,/shareNow/)});

test('no provider receives a text-only submission',async()=>{for(const provider of ['woop','buffer']){let called=false;await assert.rejects(submit(j,provider,[],{},async()=>{called=true;throw Error('must not fetch')}),e=>e.kind==='image_required');assert.equal(called,false)}});

import {requiresStudio,studioInput} from './studio-render.mjs';
test('Studio only receives confirmed plain news, never scheduled cards, photo or video',()=>{assert.equal(requiresStudio(j),true);assert.equal(requiresStudio({...j,kind:'rates'}),false);assert.equal(requiresStudio({...j,hasVideo:true}),false);assert.equal(requiresStudio({...j,imageExpected:true}),false);assert.equal(requiresStudio({...j,images:[img]}),false);assert.equal(requiresStudio({...j,confirmed:false}),false)});
test('Studio keeps original short text and uses only approved headline for long captions',()=>{assert.equal(studioInput({...j,studioText:'النص الأصلي'}).text,'النص الأصلي');assert.equal(studioInput({...j,studioText:'خبر '.repeat(400),studioTitle:'عنوان محرر معتمد'}).text,'عنوان محرر معتمد');assert.throws(()=>studioInput({...j,studioText:'خبر '.repeat(400)}),e=>e.kind==='studio_text_overflow')});

import {editorialText} from './studio-render.mjs';
const arrest='إلقاء القبض على عدد من المشتبه بتورطهم في مقتل عمر الهزاع بالحسكة خلال احتفالات اليوم الوطن ، باشرنا التحقيق مع المشتبه بهم ونواصل جمع الأدلة لكشف ملابسات الحادثة';
const officer='قائد الأمن الداخلي بالحسكة مروان العلي';
test('4128: preserve speaker separately and entire confirmed body',()=>{
 const title=officer+': إلقاء القبض على عدد من المشتبه بتورطهم في مقتل عمر الهزاع بالحسكة';
 const job={...j,text:arrest,studioText:arrest,studioTitle:title};
 assert.equal(studioInput(job).text,officer+':\n\n'+arrest);
 assert.equal(editorialText(job).caption,title+'\n\n'+arrest);
});
test('4129: standalone approved role and name is attribution, not body',()=>{
 const title='قائد الأمن الداخلي في محافظة الحسكة العميد مروان العلي';
 const body='قيادة الأمن الداخلي في محافظة الحسكة تتقدم بخالص التعازي وصادق المواساة إلى أسرة الشاب عمر الهزاع\n\nفي إطار متابعة الحادثة ألقت قوى الأمن الداخلي القبض على عدد من المشتبه بتورطهم فيها';
 const job={...j,studioText:body,studioTitle:title};
 assert.equal(studioInput(job).text,title+':\n\n'+body);
 assert.equal(editorialText(job).caption,title+':\n\n'+body);
});
test('existing explicit source never repeated or replaced with media outlet',()=>{
 const speaker='عضو لجنة العلاقات الخارجية في مجلس الشيوخ الأمريكي جين شاهين';
 const body=speaker+':\n\nنرحب بالحكومة الجديدة';
 const job={...j,studioText:body,studioTitle:'نرحب بالحكومة الجديدة',source:'صهيب اليعربي'};
 assert.equal(studioInput(job).text,body);
 assert.equal(editorialText(job).speaker,speaker);
 assert(!editorialText(job).caption.includes('صهيب اليعربي'));
 const already={...job,studioTitle:speaker};
 assert.equal(editorialText(already).caption,body);
});
test('ordinary event headline is not a fabricated speaker',()=>{
 const job={...j,studioText:'بحث الطرفان سبل التعاون',studioTitle:'وزير الخارجية يبحث سبل التعاون'};
 assert.equal(editorialText(job).speaker,'');
 assert.equal(studioInput(job).text,'وزير الخارجية يبحث سبل التعاون\n\nبحث الطرفان سبل التعاون');
});
test('speaker-only headline never replaces a long news body',()=>{
 const body='تواصل فرق التحقيق جمع الأدلة. '.repeat(45);
 const job={...j,studioText:body,studioTitle:officer};
 assert.equal(studioInput(job).text,officer+':\n\n'+body.trim());
});
test('verified attribution remains in approved headline fallback',()=>{
 const body='تفاصيل الخبر المعتمد '.repeat(100);
 const title=officer+': القبض على المشتبه بهم';
 assert.equal(studioInput({...j,studioText:body,studioTitle:title}).text,officer+':\n\nالقبض على المشتبه بهم');
});

test('4130: photo news retains entire approved title, all paragraphs and original media in both providers',()=>{
 const title='وزيرة الشؤون الاجتماعية والعمل ندى أسود: أبدأ مرحلة جديدة في خدمة بلدي الحبيب سوريا بتكليفي مسؤولية وزارة الشؤون الاجتماعية والعمل';
 const body='أتقدم بالشكر الجزيل لسيادة الرئيس أحمد الشرع على هذه الثقة وأعتز بعملي في السلك الدبلوماسي مع معالي الوزير أسعد الشيباني وفريقه الرائع\n\nأتوجه بخالص الشكر لمعالي الوزيرة هند قبوات على ما قدمته وفريقها من جهود خلال توليها مسؤولية الوزارة متمنية لها التوفيق في مهمتها الجديدة';
 const photo={...j,messageId:'4130',text:body,studioText:body,studioTitle:title,images:[img],imageExpected:true,mediaRightsVerified:true,expectedCount:1};
 assert.equal(requiresStudio(photo),false);
 const formatted={...photo,text:editorialText(photo).caption+'\n\n#ميدان_الخبر #سوريا'};
 assert.equal(formatted.text,title+'\n\n'+body+'\n\n#ميدان_الخبر #سوريا');
 assert.equal(woopBody(formatted,['asset']).content[0].text,formatted.text);
 assert(bufferMutation(formatted,['asset']).includes(JSON.stringify(formatted.text)));
 assert.deepEqual(formatted.images,photo.images);
 assert.equal(route(formatted),'woop');
 assert.equal(editorialText({...photo,studioText:title+'\n\n'+body}).caption,title+'\n\n'+body);
});
test('photo caption with no title is unchanged; no invented attribution',()=>{
 const body='أتقدم بالشكر الجزيل';
 assert.equal(editorialText({...j,text:body,studioText:body,studioTitle:'',images:[img]}).caption,body);
});
