const APPS={
 midan:{name:'ميدان الخبر',pkg:'com.midanalkhabar.app',pin:'079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c',floor:16,bytes:3182918,sha:'73cd5eaf7e7c570ac7430e07d8f67e7f6f9850cb5a8ecde9bdd9f101fa58be74',key:'apk/midan/16/73cd5eaf7e7c570ac7430e07d8f67e7f6f9850cb5a8ecde9bdd9f101fa58be74'},
 hasibat:{name:'حاسبة الليرة',pkg:'com.syrianlira.calculator',pin:'ae4461cd1629197505fea7bc540c5c63bac447a40dd66fb57433962f1d8946b5',floor:39,bytes:11980513,sha:'c5808ce7776f00ac83663ca923d374eed9594f39d4a63ba2bbc848f708182f44',versionName:'1.8.26',ownerVerifiedReference:true,referenceKey:'apk/hasibat/39/c5808ce7776f00ac83663ca923d374eed9594f39d4a63ba2bbc848f708182f44',url:'https://pjmjhlwwjmtcrtlabpoz.supabase.co/storage/v1/object/public/midan-app-releases/Hasibat-AlLira-v1.8.26.apk'},
 shamna:{name:'Shamna AI',pkg:'com.shamna.qa',pin:'65f1224f1c8539870478c1ffccfb82e02adf803686eab1a17385e547239f863e',floor:8,bytes:378517,sha:'bc13911d83e2939c40cdebe45210c80cd4a5a33cfa966e38397c81ff15b11dd9',versionName:'1.7',ownerVerifiedReference:true},
 dallalna:{name:'منصة دلّالنا',pkg:'org.chromium.webapk.af096dfb94eddea96_v2',fixed:true,floor:1,bytes:379419,sha:'3210b204e529984aa3c58d89006b3434f8baf254b68b812b76b3e5fede0a1115',versionName:'1',fileName:'Dallalna-3.apk'}
};
const HOST='https://midan-release-admin.midan-khabar.workers.dev',PUBLIC='https://midan-app-releases.midan-khabar.workers.dev',MAX=20*1024*1024,HEX=/^[a-f0-9]{64}$/,enc=new TextEncoder();
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow'};
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join(''),sha=async b=>hex(await crypto.subtle.digest('SHA-256',b));
const json=(data,status=200)=>Response.json(data,{status,headers});
const error=(code,status=400)=>json({ok:false,error:code},status);
const redir=(cookie)=>new Response(null,{status:303,headers:{...headers,location:'/',...(cookie?{'set-cookie':cookie}:{})}});
const cookie=(token,age)=>'__Host-release_session='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function html(content,js=''){
 const nonce=hex(crypto.getRandomValues(new Uint8Array(16)));
 return new Response('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>مركز إدارة الإصدارات</title><style nonce="'+nonce+'">:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#06142b;color:#f4f7fc}*{box-sizing:border-box}body{margin:0;padding:24px}main{max-width:980px;margin:0 auto}header{display:flex;justify-content:space-between;align-items:center;gap:10px}h1{font-size:clamp(22px,5vw,36px);color:#f0bc55;margin:0}p{line-height:1.75;color:#b9c9de}section,article{background:#0b1c35;border:1px solid #30476c;border-radius:20px;padding:22px;margin-top:18px}section.login{max-width:420px;margin:10vh auto}label{display:block;font-weight:650;margin-bottom:8px}input,button{font:inherit}input{width:100%;padding:14px;border:1px solid #52647e;border-radius:10px;background:#06142b;color:#f4f7fc}input[type=file]{padding:12px}button{cursor:pointer;background:#f0bc55;color:#06142b;font-weight:750;border:0;border-radius:10px;padding:12px 18px}button:disabled{opacity:.55;cursor:wait}button.secondary{color:#f4f7fc;background:#0a2d60;border:1px solid #41597b}form{margin:0}section.login button{width:100%;margin-top:16px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}.grid article{margin:0}h2{font-size:20px;margin-top:0;color:#f0bc55}.meta{color:#b9c9de;min-height:48px;line-height:1.7}.status{white-space:pre-wrap;min-height:36px;font-size:14px;color:#a6e3c2}.upload{width:100%;margin-top:10px}.retry{margin-top:8px}.alert{color:#ffd291}.small{font-size:13px}</style><main>'+content+'</main>'+(js?'<script nonce="'+nonce+'">'+js+'</script>':'')+'</html>',{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
}
const loginPage=()=>html('<section class="login"><h1>مركز إدارة الإصدارات</h1><p>لوحة خاصة بإدارة التطبيقات الرسمية.</p><form method="post" action="/login"><label for="pw">كلمة المرور</label><input id="pw" name="password" type="password" autocomplete="current-password" maxlength="128" required><button>دخول آمن</button></form></section>');
function dashboard(){
 const cards=Object.entries(APPS).map(([a,v])=>'<article data-app="'+a+'"><h2>'+esc(v.name)+'</h2><div class="meta">جارٍ جلب الإصدار المعتمد…</div><form class="release"><label>ملف APK الجديد</label><input type="file" accept=".apk,application/vnd.android.package-archive" required><button class="upload" data-action="upload">فحص واعتماد ونشر</button><button class="secondary upload" data-action="reference" hidden>تسجيل الملف الحالي كمرجع فقط</button></form><div class="status" role="status"></div><button class="secondary retry" hidden>إعادة إرسال تيليجرام</button></article>').join('');
 const js="const messages={updates_disabled:'دلّالنا إصدار نهائي لا يقبل التحديث.',fixed_file_mismatch:'يجب اختيار ملف Dallalna-3.apk الأصلي المطابق تماماً.',trusted_signer_required:'يجب توثيق توقيع التطبيق الرسمي أولاً.',reference_already_initialized:'يوجد إصدار معتمد بالفعل.',reference_conflict:'يوجد ملف مختلف يحمل رقم البناء نفسه.',publication_not_ready:'لم يكتمل ربط بوابة التحديثات؛ لم يتم اعتماد الملف أو إرساله.',baseline_unavailable:'تعذر التحقق من الإصدار المرجعي؛ لم يتم اعتماد أي ملف.',invalid_apk:'الملف ليس APK صالحاً.',verifier_unavailable:'خادم الفحص غير متاح مؤقتاً؛ أعد المحاولة.',signer_mismatch:'التوقيع لا يطابق التطبيق الرسمي.',package_mismatch:'هذا الملف يخص تطبيقاً آخر.',not_newer:'رقم البناء ليس أحدث من الإصدار المعتمد.',storage_unavailable:'تعذر التحقق من التخزين.',busy:'هناك عملية إصدار أخرى؛ أعد المحاولة.',invalid_size:'الحد الحالي 20 ميبيبايت.',unauthorized:'انتهت الجلسة؛ أعد تسجيل الدخول.'};async function update(){try{const r=await fetch('/api/status',{cache:'no-store'});if(r.status===401){location.reload();return}const data=await r.json();document.querySelector('[data-ready]').textContent=data.publicationReady?'بوابة النشر جاهزة':'النشر غير مفعّل؛ يمكن تسجيل الملفات المرجعية دون نشرها.';for(const el of document.querySelectorAll('[data-app]')){const a=el.dataset.app,v=data.apps[a];if(!v)continue;if(v.fixed){el.querySelector('.meta').textContent=v.current?'الإصدار النهائي الثابت — تم التحقق من الملف':'إصدار نهائي ثابت — ارفع Dallalna-3.apk مرة واحدة';el.querySelector('[data-action=upload]').hidden=true;el.querySelector('[data-action=reference]').hidden=!!v.current;el.querySelector('[data-action=reference]').textContent='حفظ النسخة النهائية الثابتة';el.querySelector('input').hidden=!!v.current;el.querySelector('.retry').hidden=true;continue;}el.querySelector('.meta').textContent=v.current?'الإصدار المعتمد: '+v.current.versionName+' | البناء: '+v.current.versionCode:v.bootstrap?.reference?'المرجع: '+v.bootstrap.reference.versionName+' | البناء: '+v.bootstrap.reference.versionCode:'لم يكتمل فحص الإصدار المرجعي';el.querySelector('[data-action=reference]').hidden=!!v.current||!!v.bootstrap?.reference;const retry=el.querySelector('.retry');retry.hidden=!(data.publicationReady&&v.telegram&&v.telegram.state==='rejected');if(!el.dataset.working){const t=v.telegram;el.querySelector('.status').textContent=t?'تيليجرام: '+({pending:'بانتظار الإرسال',sending:'جارٍ الإرسال',published:'تم النشر — المنشور '+t.messageId,rejected:'رفض تيليجرام الطلب',uncertain:'النتيجة غير مؤكدة؛ راجع القناة قبل أي إعادة إرسال',retry:'إعادة محاولة آمنة مجدولة'}[t.state]||t.state):'';}}}catch{}}for(const el of document.querySelectorAll('[data-app]')){const form=el.querySelector('form.release'),btn=form.querySelector('button'),status=el.querySelector('.status');form.addEventListener('submit',async e=>{e.preventDefault();const f=form.querySelector('input').files[0];if(!f)return;if(f.size>20*1024*1024){status.textContent=messages.invalid_size;return}const action=el.dataset.app==='dallalna'||e.submitter?.dataset.action==='reference'?'reference':'upload';if(!confirm(action==='reference'?'هل هذا الملف هو الإصدار الحالي الرسمي؟ لن يُنشر.':'اعتماد هذا الإصدار وإرساله إلى قناة تيليجرام؟'))return;for(const b of form.querySelectorAll('button'))b.disabled=true;el.dataset.working='1';status.textContent='جارٍ رفع الملف والتحقق من توقيعه…';try{const r=await fetch('/api/'+action+'/'+el.dataset.app,{method:'POST',headers:{'content-type':'application/octet-stream'},body:f});const v=await r.json();if(!r.ok)throw Error(messages[v.error]||v.error||'تعذر اعتماد الإصدار');status.textContent=v.fixed?'تم حفظ نسخة دلّالنا النهائية دون إعلان تحديث.':action==='reference'?'تم تسجيل المرجع دون نشر: '+v.reference.versionName:'تم اعتماد الإصدار '+v.release.versionName+'؛ جارٍ إرسال إعلان تيليجرام.';form.reset();}catch(e){status.textContent=e.message;}finally{for(const b of form.querySelectorAll('button'))b.disabled=false;delete el.dataset.working;setTimeout(update,8000);}});el.querySelector('.retry').addEventListener('click',async()=>{if(!confirm('إعادة محاولة الإرسال بعد رفض صريح من تيليجرام؟'))return;await fetch('/api/retry/'+el.dataset.app,{method:'POST'});await update();});}update();setInterval(()=>{if(!document.hidden)update();},15000);";
 return html('<header><h1>مركز إدارة الإصدارات</h1><form action="/logout" method="post"><button class="secondary">تسجيل الخروج</button></form></header><p>ارفع إصدارات التطبيقات الثلاثة، واحفظ ملف دلّالنا النهائي مرة واحدة. يتم فحص الحزمة والتوقيع ورقم البناء قبل اعتماد الإصدار، ثم يُرسل إلى قناة ميدان الخبر.</p><section class="alert small" data-ready>جارٍ فحص جاهزية النشر…</section><section class="alert small">الحد الحالي للملف 20 MiB. لا يتم اعتماد أي توقيع غير موثوق. إشعارات الدفع FCM تحتاج ربطاً منفصلاً؛ واجهة التحقق من الإصدار متاحة للتطبيقات التي تدعمها.</section><div class="grid">'+cards+'</div>',js);
}
async function exactBody(request,limit=MAX,expected=null){
 if(!request.body)throw Error('invalid_size');
 const rd=request.body.getReader(),chunks=[];let n=0;try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>limit||expected!==null&&n>expected){await rd.cancel();throw Error('invalid_size')}chunks.push(x.value);}}finally{rd.releaseLock()}
 if(n<1024||expected!==null&&n!==expected)throw Error('invalid_size');const out=new Uint8Array(n);let off=0;for(const b of chunks){out.set(b,off);off+=b.length;}return out;
}
async function inspect(env,b){
 const digest=await sha(b);const r=await env.PUBLISHER.fetch(new Request('https://publisher.internal/internal/owner-release/inspect',{method:'POST',headers:{'content-type':'application/octet-stream','x-release-size':String(b.byteLength),'x-release-sha256':digest},body:b}));let x;try{x=await r.json()}catch{throw Error('verifier_unavailable')}
 if(r.status!==200)throw Error(r.status===422?'invalid_apk':'verifier_unavailable');
 if(x?.signatureVerified!==true||x.sha256!==digest||x.bytes!==b.byteLength||!HEX.test(x.certificateSha256||'')||!Number.isSafeInteger(x.versionCode)||x.versionCode<1||!/^[A-Za-z0-9._+-]{1,64}$/.test(x.versionName||''))throw Error('verifier_unavailable');
 return x;
}
function meta(app,info,source){return {app,versionCode:info.versionCode,versionName:info.versionName,packageName:info.packageName,certificateSha256:info.certificateSha256,sha256:info.sha256,bytes:info.bytes,apkUrl:PUBLIC+'/files/managed/'+app+'/'+info.sha256+'.apk',status:'verified_owner_release',source,approvedAt:new Date().toISOString(),automaticIngestionVerified:false};}
const fileKey=(app,digest)=>'managed/apk/'+app+'/'+digest;
export class ReleaseCoordinator{
 constructor(state,env){this.state=state;this.env=env;this.s=state.storage;this.busy=false;}
 async session(request){
  const c=request.headers.get('cookie')||'',m=/(?:^|;\s*)__Host-release_session=([a-f0-9]{64})(?:;|$)/.exec(c);if(!m)return null;
  const key='session/'+await sha(enc.encode(m[1])),exp=await this.s.get(key);return Number.isSafeInteger(exp)&&exp>Date.now()?key:null;
 }
 async login(req){
  if(req.headers.get('origin')!==HOST)return error('forbidden',403);
  const ip=(req.headers.get('cf-connecting-ip')||'unknown').slice(0,100),now=Date.now(),window=Math.floor(now/900000),id=await sha(enc.encode(ip));
  const ok=await this.s.transaction(async t=>{const key='rate/'+id,global='global-rate';const a=await t.get(key)||{},g=await t.get(global)||{};const count=a.window===window?a.count:0,total=g.window===window?g.count:0;if(count>=5||total>=30)return false;await t.put({[key]:{window,count:count+1},[global]:{window,count:total+1}});return true;});
  if(!ok)return new Response('محاولات كثيرة. أعد المحاولة بعد 15 دقيقة.',{status:429,headers});
  if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get('content-type')||''))return error('invalid_request');
  const length=Number(req.headers.get('content-length'));if(Number.isFinite(length)&&length>1024)return error('invalid_request',413);let raw='';const decoder=new TextDecoder(),reader=req.body?.getReader();if(!reader)return error('invalid_request');let size=0;try{for(;;){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>1024){await reader.cancel();return error('invalid_request',413);}raw+=decoder.decode(x.value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}const password=new URLSearchParams(raw).get('password')||'';
  if(password.length>128||!this.env.PASSWORD_RECORD)return error('invalid_credentials',401);
  let p;try{p=JSON.parse(this.env.PASSWORD_RECORD);if(!HEX.test(p?.salt||'')||!HEX.test(p?.hash||''))throw Error('invalid_record');}catch{return error('unavailable',503)}
  const salt=Uint8Array.from(p.salt.match(/../g),v=>parseInt(v,16)),k=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  const digest=hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},k,256));
  let diff=0;for(let i=0;i<64;i++)diff|=digest.charCodeAt(i)^p.hash.charCodeAt(i);
  if(diff)return new Response('كلمة المرور غير صحيحة. عد إلى الصفحة وحاول مجدداً.',{status:401,headers});
  const token=hex(crypto.getRandomValues(new Uint8Array(32)));await this.s.put('session/'+await sha(enc.encode(token)),now+28800000);await this.s.delete('rate/'+id);return redir(cookie(token,28800));
 }
 async commitScheduled(records,when){
  // Commit release/job state and the earliest alarm together; never postpone an existing alarm.
  await this.s.transaction(async t=>{
   if(records)await t.put(records);
   const alarm=await t.getAlarm();
   if(alarm===null||alarm>when)await t.setAlarm(when);
  });
 }
 async save(app,b,info,source,announce){
  const v=meta(app,info,source),k=fileKey(app,info.sha256);await this.env.RELEASE_FILES.put(k,b);
  const back=await this.env.RELEASE_FILES.get(k,'arrayBuffer');if(!back||back.byteLength!==info.bytes||await sha(back)!==info.sha256)throw Error('storage_unavailable');
  const map={['approved/'+app+'/'+v.sha256]:v,['current/'+app]:v};
  if(announce)map['telegram/'+app+'/'+v.sha256]={app,sha:v.sha256,state:'pending',attempts:0,due:Date.now()};
  if(announce)await this.commitScheduled(map,Date.now()+1000);
  else await this.s.put(map);
  return v;
 }
 async baseline(app){
  const a=APPS[app];let b;
  if(a.fixed)throw Error('updates_disabled');
  const old=await this.s.get('current/'+app);
  if(old){if(old.packageName!==a.pkg||old.certificateSha256!==a.pin||!Number.isSafeInteger(old.versionCode)||old.versionCode<a.floor||!HEX.test(old.sha256||''))throw Error('baseline_unavailable');return old;}
  const saved=await this.s.get('owner-reference/'+app);
  if(saved&&saved.status==='verified_reference_only'&&saved.packageName===a.pkg&&a.pin&&saved.certificateSha256===a.pin&&Number.isSafeInteger(saved.versionCode)&&saved.versionCode>=a.floor&&HEX.test(saved.sha256||''))return saved;
  if(a.ownerVerifiedReference){
   // The owner-confirmed APK was independently signature- and digest-verified.
   // This is a trust reference only; it is not publicly promoted or uploaded.
   const v={versionCode:a.floor,versionName:a.versionName,packageName:a.pkg,certificateSha256:a.pin,sha256:a.sha,bytes:a.bytes,status:'verified_reference_only'};
   await this.s.put('bootstrap/'+app,{state:'verified_reference_only',reference:v,at:new Date().toISOString()});return v;
  }
  if(!a.pin||a.referenceUnresolved)throw Error('baseline_unavailable');
  const referenceKey=a.key||a.referenceKey;
  const x=referenceKey?await this.env.RELEASE_FILES.get(referenceKey,'arrayBuffer'):null;
  if(x){if(x.byteLength!==a.bytes)throw Error('baseline_unavailable');b=new Uint8Array(x);}
  else if(a.url){const r=await fetch(a.url,{redirect:'error',signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error('baseline_unavailable');b=await exactBody(r,MAX,a.bytes);}
  else throw Error('baseline_unavailable');
  if(a.sha&&await sha(b)!==a.sha)throw Error('baseline_unavailable');
  const info=await inspect(this.env,b);
  if(info.packageName!==a.pkg||info.certificateSha256!==a.pin||info.versionCode<a.floor)throw Error('baseline_unavailable');
  // A local trust reference is not a public release. Never promote it as a side effect of verification.
  const v={versionCode:info.versionCode,versionName:info.versionName,packageName:info.packageName,certificateSha256:info.certificateSha256,sha256:info.sha256,bytes:info.bytes,status:'verified_reference_only'};
  await this.s.put('bootstrap/'+app,{state:'verified_reference_only',reference:v,at:new Date().toISOString()});
  return v;
 }
 async registerReference(req,app){
  if(this.busy)return error('busy',409);this.busy=true;
  try{
   if(req.headers.get('content-type')!=='application/octet-stream')return error('invalid_type',415);
   const a=APPS[app];
   if(a.fixed){
    // Accept only the exact immutable, previously verified owner file. No update, push or Telegram announcement.
    const b=await exactBody(req,MAX,a.bytes);
    if(await sha(b)!==a.sha)return error('fixed_file_mismatch',422);
    const k=fileKey(app,a.sha);await this.env.RELEASE_FILES.put(k,b);
    const stored=await this.env.RELEASE_FILES.get(k,'arrayBuffer');
    if(!stored||stored.byteLength!==a.bytes||await sha(stored)!==a.sha)throw Error('storage_unavailable');
    const v={app,packageName:a.pkg,versionCode:a.floor,versionName:a.versionName,sha256:a.sha,bytes:a.bytes,apkUrl:PUBLIC+'/files/managed/'+app+'/'+a.sha+'.apk',status:'verified_fixed_release',updatesEnabled:false,fileName:a.fileName};
    await this.s.put({['current/'+app]:v,['approved/'+app+'/'+a.sha]:v});
    return json({ok:true,reference:v,published:false,fixed:true});
   }
   if(!a.pin)return error('trusted_signer_required',409);
   if(await this.s.get('current/'+app))return error('reference_already_initialized',409);
   const b=await exactBody(req),info=await inspect(this.env,b);
   if(info.packageName!==a.pkg)return error('package_mismatch',422);
   if(info.certificateSha256!==a.pin)return error('signer_mismatch',422);
   const prev=await this.s.get('owner-reference/'+app);
   if(info.versionCode<a.floor||prev&&info.versionCode<prev.versionCode)return error('not_newer',409);
   if(prev&&info.versionCode===prev.versionCode&&info.sha256!==prev.sha256)return error('reference_conflict',409);
   const v={versionCode:info.versionCode,versionName:info.versionName,packageName:info.packageName,certificateSha256:info.certificateSha256,sha256:info.sha256,bytes:info.bytes,status:'verified_reference_only'};
   await this.s.put({['owner-reference/'+app]:v,['bootstrap/'+app]:{state:'verified_reference_only',reference:v,at:new Date().toISOString()}});
   return json({ok:true,reference:v,published:false});
  }catch(e){const code=/^(?:invalid_size|invalid_apk|verifier_unavailable)$/.test(e?.message||'')?e.message:'storage_unavailable';return error(code,code==='invalid_size'?413:code==='invalid_apk'?422:503);}
  finally{this.busy=false;}
 }
 async upload(req,app){
  if(this.busy)return error('busy',409);this.busy=true;
  try{
   if(APPS[app].fixed)return error('updates_disabled',409);
   // Keep publication fail-closed until the independent public gateway and immutable download route pass live integration checks.
   if(this.env.PUBLIC_RELEASES_READY!=='true')return error('publication_not_ready',503);
   if(req.headers.get('content-type')!=='application/octet-stream')return error('invalid_type',415);
   const b=await exactBody(req),info=await inspect(this.env,b),a=APPS[app];
   if(info.packageName!==a.pkg)return error('package_mismatch',422);
   if(a.pin&&info.certificateSha256!==a.pin)return error('signer_mismatch',422);
   const old=await this.baseline(app);
   if(info.certificateSha256!==old.certificateSha256)return error('signer_mismatch',422);
   if(info.sha256===old.sha256){
    if(old.status==='verified_reference_only')return error('not_newer',409);
    const job=await this.s.get('telegram/'+app+'/'+old.sha256);
    if(job&&['pending','retry','sending'].includes(job.state))await this.commitScheduled(null,Math.max(Date.now(),job.due||0));
    return json({ok:true,release:old,duplicate:true});
   }
   if(info.versionCode<=Math.max(old.versionCode,a.floor))return error('not_newer',409);
   const v=await this.save(app,b,info,'owner_upload',true);return json({ok:true,release:v});
  }catch(e){const code=/^(?:invalid_size|invalid_apk|verifier_unavailable|baseline_unavailable|storage_unavailable)$/.test(e?.message||'')?e.message:'storage_unavailable';return error(code,code==='invalid_size'?413:code==='invalid_apk'?422:503);}
  finally{this.busy=false;}
 }
 async status(){const apps={};for(const app of Object.keys(APPS)){const current=await this.s.get('current/'+app);apps[app]={fixed:!!APPS[app].fixed,expectedFile:APPS[app].fileName||null,current:current||null,telegram:current?await this.s.get('telegram/'+app+'/'+current.sha256)||null:null,bootstrap:await this.s.get('bootstrap/'+app)||null};}return json({apps,publicationReady:this.env.PUBLIC_RELEASES_READY==='true'});}
 async alarm(){
  // Provider outages must not exhaust the platform's finite automatic alarm retries.
  try{await this.drainAnnouncements();}
  catch{
   // If durable storage itself is unavailable, propagate failure for platform retry.
   // Jobs already marked sending are reconciled as uncertain, never blindly resent.
   await this.commitScheduled(null,Date.now()+60*1000);
  }
 }
 async drainAnnouncements(){
  // Pausing publication must stop scheduled delivery as well as fresh approvals.
  if(this.env.PUBLIC_RELEASES_READY!=='true'){
   // Retain a low-frequency wakeup only while there is unfinished work. Never contact the publisher while paused.
   const pending=await this.s.list({prefix:'telegram/'});
   if([...pending.values()].some(j=>['pending','retry','sending'].includes(j.state)))await this.commitScheduled(null,Date.now()+15*60*1000);
   return;
  }
  const entries=await this.s.list({prefix:'telegram/'});let next=null;
  for(const [key,j] of entries){
   if(j.state==='sending'){await this.s.put(key,{...j,state:'uncertain'});continue;}
   if(!['pending','retry'].includes(j.state))continue;
   if(APPS[j.app]?.fixed){await this.s.put(key,{...j,state:'rejected',error:'updates_disabled'});continue;}
   if(j.due>Date.now()){next=next===null?j.due:Math.min(next,j.due);continue;}
   const release=await this.s.get('approved/'+j.app+'/'+j.sha);let b=release&&await this.env.RELEASE_FILES.get(fileKey(j.app,j.sha),'arrayBuffer');
   if(!release||!b||b.byteLength!==release.bytes||await sha(b)!==j.sha){const attempts=(j.storageAttempts||0)+1;const n=attempts>=5?{...j,state:'rejected',error:'storage_unavailable',storageAttempts:attempts}:{...j,state:'retry',due:Date.now()+60000,storageAttempts:attempts};await this.s.put(key,n);if(n.state==='retry')next=next===null?n.due:Math.min(next,n.due);continue;}
   const sending={...j,state:'sending',attempts:j.attempts+1};await this.s.put(key,sending);let x;
   try{const r=await this.env.PUBLISHER.fetch(new Request('https://publisher.internal/internal/owner-release/telegram',{method:'POST',headers:{'content-type':'application/octet-stream','x-release-size':String(release.bytes),'x-release-sha256':j.sha,'x-release-app':j.app,'x-release-version':release.versionName},body:b}));x=await r.json()}catch{x={state:'uncertain'};}
   let n={...sending,state:'uncertain'};
   if(x?.state==='published'&&Number.isSafeInteger(x.messageId))n={...sending,state:'published',messageId:x.messageId};
   else if(x?.state==='rejected')n={...sending,state:'rejected',error:x.error||'telegram_rejected'};
   else if(x?.state==='retry'){n=sending.attempts<5?{...sending,state:'retry',due:Date.now()+1000*Math.max(1,Math.min(3600,Number(x.retryAfter)||60))}:{...sending,state:'rejected',error:'telegram_retry_limit'};}
   await this.s.put(key,n);if(n.state==='retry')next=next===null?n.due:Math.min(next,n.due);
   // One release per alarm, so a failed provider does not hold all other releases.
   next=next===null?Date.now()+1000:Math.min(next,Date.now()+1000);break;
  }
  if(next!==null)await this.commitScheduled(null,next);
 }
 async fetch(req){
  const u=new URL(req.url),p=u.pathname;
  if(p.startsWith('/internal/')){
   if(u.hostname!=='release.internal')return error('not_found',404);
   const m=/^\/internal\/(current|bootstrap)\/(midan|hasibat|shamna|dallalna)$/.exec(p);
   if(m&&m[1]==='current'&&req.method==='GET'){const v=await this.s.get('current/'+m[2]);return v?json(v):error('not_found',404);}
   if(m&&m[1]==='bootstrap'&&req.method==='POST'){
    if(this.busy)return error('busy',409);this.busy=true;try{return json(await this.baseline(m[2]));}catch(e){const reason=/^[a-z_]{1,60}$/.test(e?.message||'')?e.message:'baseline_unavailable';await this.s.put('bootstrap/'+m[2],{state:'failed',reason,at:new Date().toISOString()});return error(reason,503);}finally{this.busy=false;}
   }
   const f=/^\/internal\/file\/(midan|hasibat|shamna|dallalna)\/([a-f0-9]{64})$/.exec(p);
   if(f&&req.method==='GET'){const v=await this.s.get('approved/'+f[1]+'/'+f[2]);return v?json(v):error('not_found',404);}
   return error('not_found',404);
  }
  if(u.origin!==HOST||u.search)return error('not_found',404);
  if(p==='/login'&&req.method==='POST')return this.login(req);
  const session=await this.session(req);
  if(p==='/'&&req.method==='GET')return session?dashboard():loginPage();
  if(!session)return error('unauthorized',401);
  if(req.method==='POST'&&req.headers.get('origin')!==HOST)return error('forbidden',403);
  if(p==='/logout'&&req.method==='POST'){await this.s.delete(session);return redir(cookie('',0));}
  if(p==='/api/status'&&req.method==='GET')return this.status();
  const m=/^\/api\/(upload|reference|retry)\/(midan|hasibat|shamna|dallalna)$/.exec(p);
  if(m&&req.method==='POST'){
   if(m[1]==='upload')return this.upload(req,m[2]);
   if(m[1]==='reference')return this.registerReference(req,m[2]);
   if(APPS[m[2]].fixed)return error('updates_disabled',409);
   if(this.env.PUBLIC_RELEASES_READY!=='true')return error('publication_not_ready',503);
   const v=await this.s.get('current/'+m[2]);if(!v)return error('not_found',404);
   const key='telegram/'+m[2]+'/'+v.sha256,j=await this.s.get(key);if(j?.state!=='rejected')return error('not_retryable',409);
   await this.commitScheduled({[key]:{...j,state:'pending',attempts:0,storageAttempts:0,due:Date.now()}},Date.now()+1000);return json({ok:true});
  }
  return error('not_found',404);
 }
}
export default {
 async fetch(req,env){const u=new URL(req.url);
  // Only service bindings can use the internal host. Public requests cannot reach these routes.
  if(u.pathname.startsWith('/internal/')&&u.hostname!=='release.internal')return error('not_found',404);
  if(u.hostname!=='release.internal'&&u.origin!==HOST)return error('not_found',404);
  return env.COORDINATOR.get(env.COORDINATOR.idFromName('owner-release-v1')).fetch(req);
 },
 async queue(batch,env){const stub=env.COORDINATOR.get(env.COORDINATOR.idFromName('owner-release-v1'));for(const m of batch.messages){const app=m.body?.app;if(m.body?.kind!=='bootstrap-v1'||!Object.hasOwn(APPS,app)){m.ack();continue;}
  try{const r=await stub.fetch('https://release.internal/internal/bootstrap/'+app,{method:'POST'});let data;try{data=await r.json()}catch{data={error:'unavailable'}}await env.RELEASE_FILES.put('admin/bootstrap/'+app,JSON.stringify({status:r.status,result:r.ok?{versionName:data.versionName,versionCode:data.versionCode,packageName:data.packageName,certificateSha256:data.certificateSha256,sha256:data.sha256,bytes:data.bytes}:data,at:new Date().toISOString()}));if(r.ok||m.attempts>=3)m.ack();else m.retry({delaySeconds:30});}catch{m.retry({delaySeconds:30});}}
 }
};