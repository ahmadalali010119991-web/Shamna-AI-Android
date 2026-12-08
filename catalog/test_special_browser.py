import pathlib,subprocess,re,base64,json,shutil,tempfile,os,sys,threading,http.server
root=pathlib.Path(__file__).resolve().parents[1]
a=root/'app/src/main/assets'
out=root/'special-test-output';out.mkdir(exist_ok=True)
chrome=shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chromium-browser')
if not chrome:raise RuntimeError('No browser on runner')
source=(a/'index.html').read_text()
script=r"""
(async()=>{
const results=[],check=(v,n)=>{if(!v)throw Error(n);results.push(n)};
function fixture(c){const x=document.createElement('canvas');x.width=1920;x.height=1080;const b=x.getContext('2d');b.fillStyle=c;b.fillRect(0,0,x.width,x.height);b.fillStyle='#edc280';b.fillRect(700,110,520,860);return x;}
function sample(w,h,c){const x=document.createElement('canvas');x.width=w;x.height=h;const b=x.getContext('2d');const gr=b.createLinearGradient(0,0,w,h);gr.addColorStop(0,c);gr.addColorStop(1,'#a58a61');b.fillStyle=gr;b.fillRect(0,0,w,h);b.fillStyle='#35455d';b.beginPath();b.ellipse(w*.5,h*.78,w*.32,h*.42,0,0,Math.PI*2);b.fill();b.fillStyle='#c7a781';b.beginPath();b.ellipse(w*.5,h*.30,w*.17,h*.16,0,0,Math.PI*2);b.fill();return x;}
function put(name){const x=document.createElement('pre');x.id=name;x.textContent=C.toDataURL('image/png').split(',')[1];document.body.append(x);}
try{
 check(await typographyReady,'all bundled fonts loaded');
 check(templateMode==='news','default news');
 photo=sample(1080,1440,'#26465f');firstName='صورة اختبار';$('news').value='هذا نص توضيحي لا يمثل تصريحاً حقيقياً.';
 switchTemplate('quote');$('speakerName').value='اسم الشخصية';$('speakerRole').value='الصفة الرسمية';$('badgeType').value='تنويه';
 check(render(),'quote renders');check($('photoFit').value==='auto'&&$('zoom').value==='100','special auto framing resets');const r=editorialGeometry(1080,1440,790,1350,'auto',1,.5,.5);check(r.dw>=790*.90&&Math.abs(r.dw/r.dh-.75)<1e-8,'portrait fills width without distortion');check(C.width===1200&&C.height===1500,'quote default 4:5');put('quotePNG');
 for(const ratio of Object.keys(formats)){ $('ratio').value=ratio;check(render(),'quote '+ratio);check(C.width===formats[ratio][0]&&C.height===formats[ratio][1],'quote dimensions '+ratio); }
 $('news').value='';check(!render()&&$('save').disabled,'empty quote blocks export');$('news').value='نص تجريبي للبيان؛ لا يمثل خبراً حقيقياً.';
 switchTemplate('official');$('officialTitle').value='عنوان البيان التجريبي';$('officialOrg').value='الجهة الناشرة';secondPhoto=sample(1920,1080,'#566955');secondName='صورة ثانية';$('thumb').src=photo.toDataURL();$('thumb2').src=secondPhoto.toDataURL();
 $('portraitName').value='الشخصية الأولى';$('portraitName2').value='الشخصية الثانية';check(render(),'official with two pictures');put('officialPNG');
 const control=(id,value)=>{const el=$(id);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));render();};
 const changes=(id,value)=>{const orig=$(id).value,before=C.toDataURL();control(id,value);check(C.toDataURL()!==before,'visual change '+id);control(id,orig);};
 changes('source','مصدر الاختبار');changes('officialOrg','جهة أخرى');changes('officialTitle','عنوان مختلف');changes('fontChoice','Amiri');changes('specialSize','52');changes('titleSize','64');changes('nameSize','37');changes('sourceSize','32');changes('textWeight','400');changes('lineSpace','160');changes('specialAlign','center');changes('specialPaper','#d9e8ef');changes('specialBg','#283e57');
 control('fitMode','exact');control('specialSize','115');$('news').value='نص طويل '.repeat(400);check(!render()&&$('save').disabled,'exact oversized text blocks export');$('news').value='نص تجريبي للبيان؛ لا يمثل خبراً حقيقياً.';control('fitMode','auto');control('specialSize','70');check(render(),'automatic mode restores valid output');
 const circlePNG=C.toDataURL();$('portraitShape2').value='square';check(render(),'independent square and circle');check(C.toDataURL()!==circlePNG,'shape changes pixels');const mixed=C.toDataURL();$('portraitSize2').value=60;check(render(),'independent frame size');check(C.toDataURL()!==mixed,'frame size changes pixels');const noPhone=C.toDataURL();$('phoneIcon').click();check($('phoneIcon').getAttribute('aria-pressed')==='true'&&C.toDataURL()!==noPhone,'phone icon changes pixels');put('phonePNG');const auto=editorialGeometry(1920,1080,550,550,'auto',1,.5,.5);check(auto.dw>=550&&auto.dh>400&&Math.abs(auto.dw/auto.dh-1920/1080)<1e-8,'landscape large in statement frame');const first=photo,second=secondPhoto;$('swapPhotos').click();check(photo===second&&secondPhoto===first,'swap preserves both images');check($('portraitName').value==='الشخصية الثانية'&&$('portraitName2').value==='الشخصية الأولى'&&$('portraitShape').value==='square'&&$('portraitSize').value==='60','swap names shapes and sizes');
 $('zoom2').value=60;check(render(),'second zoom 60 percent');check($('zoomValue2').textContent==='60%','second zoom label');
 for(const ratio of Object.keys(formats)){ $('ratio').value=ratio;check(render(),'official '+ratio); }
 $('specialFB').checked=false;check(render(),'facebook toggle');$('specialTG').checked=false;check(render(),'telegram toggle');
 $('officialTitle').value='';check(!render(),'missing title blocks export');$('officialTitle').value='عنوان البيان التجريبي';$('news').value='طويل '.repeat(4500);check(!render(),'overflow blocks export');
 $('news').value='خبر عادي تجريبي';switchTemplate('news');check($('photoFit').value==='contain','news contain unchanged');check(render(),'ordinary template still works');changes('fontChoice','Noto');changes('specialSize','50');changes('specialAlign','center');check(!document.getElementById('specialFields').getBoundingClientRect().height,'special fields hidden');
 // Real source photos from the bundled gallery, with conspicuous test-only copy.
 $('specialTG').checked=$('specialFB').checked=true;photo=await decodeData('portraits/p007-london-2016.jpg');switchTemplate('quote');$('speakerName').value='معاينة تصميم';$('speakerRole').value='اختبار بصري — ليس تصريحاً';$('badgeType').value='';$('news').value='هذه معاينة تجريبية لتوزيع النص والصورة في القالب الجديد.\nيُختبر هنا وضوح الخط وتوازن المساحات، ولا تُنسب هذه الكلمات إلى الشخصية الظاهرة.';
 check(render(),'actual portrait quote preview');changes('source','المصدر التجريبي');changes('speakerName','اسم آخر');changes('speakerRole','صفة أخرى');const beforeName=C.toDataURL();$('showSpeaker').checked=false;render();check(C.toDataURL()!==beforeName,'hide speaker changes pixels');$('showSpeaker').checked=true;render();check($('specialTG').checked&&$('specialFB').checked,'both social accounts enabled on photographic preview');put('quoteRealPNG');
 switchTemplate('official');secondPhoto=await decodeData('portraits/p048-portrait-2017.jpg');$('officialTitle').value='معاينة تجريبية لقالب البيان الرسمي';$('officialOrg').value='اختبار بصري — ليس بياناً حقيقياً';$('news').value='يختبر هذا النص توزيع العنوان والمتن والصورتين داخل القالب. صُممت البطاقة لتستوعب الفقرات القصيرة والمتوسطة دون فراغات مبالغ فيها.\n\nهذه معاينة للتصميم فقط، ولا تتضمن معلومات عن حدث حقيقي أو تصريح صادر عن أي شخصية.';
 $('portraitName').value='الشخصية الأولى — معاينة';$('portraitName2').value='الشخصية الثانية — معاينة';$('portraitShape').value=$('portraitShape2').value='circle';$('portraitSize').value=$('portraitSize2').value='92';setPhone(true);check(render(),'actual two-photo statement preview');put('officialRealPNG');setPhone(false);check(render(),'phone off');$('portraitShape').value=$('portraitShape2').value='square';check(render(),'square frames');put('squareRealPNG');
 // Test the permanent notice in the PNG canvas, including second-only selections.
 const strip=()=>{const y=Math.floor((H-233)*C.width/W),h=Math.floor(40*C.width/W);return Array.from(g.getImageData(0,y,C.width,h).data).reduce((sum,n)=>sum+n,0);};
 for(const mode of ['official','quote','news']){
  switchTemplate(mode);const subject=mode==='official'?secondPhoto:photo;
  for(const ratio of Object.keys(formats)){
   $('ratio').value=ratio;subject.midanIllustration=false;lastKey=null;render();const unmarked=strip();
   subject.midanIllustration=true;lastKey=null;render();
   check(strip()!==unmarked && activeText.includes(illustrationNotice),'disclosure burned into '+mode+' '+ratio);
  }
  subject.midanIllustration=false;
 }
 const el=document.createElement('pre');el.id='testResults';el.textContent=JSON.stringify({ok:true,results});document.body.append(el);
}catch(e){const el=document.createElement('pre');el.id='testResults';el.textContent=JSON.stringify({ok:false,results,error:String(e.stack||e)});document.body.append(el);}
})();
"""
test=a/'special-test.html';test.write_text(source.replace('</body>', '<script>'+script+'</script></body>'))
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *args,**kw:Quiet(*args,directory=str(a),**kw))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with tempfile.TemporaryDirectory() as profile:
  proc=subprocess.run([chrome,'--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--virtual-time-budget=40000','--dump-dom','http://127.0.0.1:'+str(server.server_port)+'/special-test.html'],capture_output=True,text=True,timeout=120)
  match=re.search(r'<pre id="testResults">(.*?)</pre>',proc.stdout,re.S)
  if not match:raise RuntimeError('Browser result unavailable '+proc.stderr[-1500:])
  import html
  data=json.loads(html.unescape(match.group(1)))
  (out/'results.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
  for id,n in [('quotePNG','quote.png'),('officialPNG','official.png'),('quoteRealPNG','quote-real.png'),('officialRealPNG','official-real.png'),('phonePNG','phone.png'),('squareRealPNG','square-real.png')]:
   m=re.search(r'<pre id="'+id+r'">([A-Za-z0-9+/=]+)</pre>',proc.stdout)
   if m:(out/n).write_bytes(base64.b64decode(m.group(1)))
  print(data)
  if not data['ok']:raise RuntimeError(data['error'])
finally:
 server.shutdown();test.unlink(missing_ok=True)
