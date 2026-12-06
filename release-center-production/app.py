import base64, hashlib, hmac, html, json, os, re, secrets, sqlite3, time, urllib.error, urllib.parse, urllib.request
from contextlib import contextmanager
from pathlib import Path
from flask import Flask, abort, flash, get_flashed_messages, redirect, render_template_string, request, send_file, session, url_for
from verifier.apk_audit import inspect_apk, AuditError, MAX
from verifier.sdk_verify import cross_check

APPS={
 'midan':{'name':'ميدان الخبر','icon':'📰','package':'com.midanalkhabar.app','version':'1.3.12','code':16,'signer':'079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c','digest':'73cd5eaf7e7c570ac7430e07d8f67e7f6f9850cb5a8ecde9bdd9f101fa58be74','bytes':3182918},
 'hasibat':{'name':'حاسبة الليرة','icon':'💱','package':'com.syrianlira.calculator','version':'1.8.26','code':39,'signer':'ae4461cd1629197505fea7bc540c5c63bac447a40dd66fb57433962f1d8946b5','digest':'c5808ce7776f00ac83663ca923d374eed9594f39d4a63ba2bbc848f708182f44','bytes':11980513},
 'shamna':{'name':'Shamna AI','icon':'✨','package':'com.shamna.qa','version':'1.7','code':8,'signer':'65f1224f1c8539870478c1ffccfb82e02adf803686eab1a17385e547239f863e','digest':'bc13911d83e2939c40cdebe45210c80cd4a5a33cfa966e38397c81ff15b11dd9','bytes':378517},
 'dallalna':{'name':'دلّالنا','icon':'🏠','package':'org.chromium.webapk.af096dfb94eddea96_v2','version':'1','code':1,'fixed':True,'file':'Dallalna-3.apk','digest':'3210b204e529984aa3c58d89006b3434f8baf254b68b812b76b3e5fede0a1115','bytes':379419}
}
BASE=Path(os.environ.get('DATA_DIR','/data')).resolve(); STORE=BASE/'releases'; DB=BASE/'release-center.sqlite3'
ARCHIVE_QUOTA=400*1024*1024
PUBLIC_BASE=os.environ.get('PUBLIC_BASE_URL','').rstrip('/')
BASE.mkdir(parents=True,exist_ok=True); STORE.mkdir(mode=0o700,parents=True,exist_ok=True)
app=Flask(__name__); app.config.update(SECRET_KEY=os.environ.get('SESSION_SECRET',''),MAX_CONTENT_LENGTH=MAX+1024*1024,SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SECURE=True,SESSION_COOKIE_SAMESITE='Strict',PERMANENT_SESSION_LIFETIME=3600)

STYLE='''*{box-sizing:border-box}body{margin:0;background:#09172b;color:#f5f7fc;font-family:system-ui,sans-serif;line-height:1.75}main{max-width:1100px;margin:auto;padding:24px}h1{color:#f0bc55;margin:0}h2{font-size:20px;margin-top:0}p,small{color:#bcc9dc}.notice,article{background:#12243e;border:1px solid #334a69;padding:20px;border-radius:16px}.notice{margin:16px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}button,input{font:inherit;padding:11px;border-radius:8px}button{background:#f0bc55;color:#09172b;border:0;cursor:pointer;font-weight:bold}input{width:100%;margin:10px 0;background:#09172b;color:white;border:1px solid #526781}.muted{color:#a7bad1;font-size:13px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}.login{max-width:420px;margin:12vh auto}.tag{color:#f0bc55;font-size:14px}.good{color:#7ee0aa}.bad{color:#ffaaaa}a{color:#f0bc55}table{width:100%;border-collapse:collapse;font-size:13px}td,th{padding:8px;border-bottom:1px solid #334a69;text-align:right}'''


@contextmanager
def connect():
 c=sqlite3.connect(DB,timeout=15);c.row_factory=sqlite3.Row;c.execute('PRAGMA journal_mode=WAL');c.execute('PRAGMA foreign_keys=ON')
 try:
  yield c
  c.commit()
 except Exception:
  c.rollback();raise
 finally:c.close()

def init_db():
 with connect() as c:
  c.executescript('''CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS login_rate(bucket TEXT PRIMARY KEY,count INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS releases(id INTEGER PRIMARY KEY, app TEXT NOT NULL, version TEXT NOT NULL, code INTEGER NOT NULL, digest TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, signer TEXT NOT NULL, file_path TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(app,code)); CREATE TABLE IF NOT EXISTS active(app TEXT PRIMARY KEY,release_id INTEGER NOT NULL REFERENCES releases(id)); CREATE TABLE IF NOT EXISTS operations(id INTEGER PRIMARY KEY,release_id INTEGER NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,details TEXT NOT NULL DEFAULT '',updated INTEGER NOT NULL,UNIQUE(release_id,kind));''')
init_db()

@app.after_request
def headers(resp):
 resp.headers['Cache-Control']='no-store';resp.headers['X-Content-Type-Options']='nosniff';resp.headers['X-Frame-Options']='DENY';resp.headers['Referrer-Policy']='no-referrer';resp.headers['Content-Security-Policy']="default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' data:";resp.headers['Permissions-Policy']='camera=(), microphone=(), geolocation=()';return resp

def authed():return bool(session.get('ok') is True)
def csrf():
 if 'csrf' not in session:session['csrf']=secrets.token_urlsafe(32)
 return session['csrf']
def check_csrf():
 expected=str(session.get('csrf',''));given=str(request.form.get('csrf',''))
 if len(expected)<32 or not hmac.compare_digest(given,expected):abort(400)
def shell(title,body):return render_template_string('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+html.escape(title)+'</title><style>'+STYLE+'</style><main>'+body+'</main></html>')

def current(appid):
 with connect() as c:
  row=c.execute('SELECT r.* FROM active a JOIN releases r ON r.id=a.release_id WHERE a.app=?',(appid,)).fetchone()
 if row:return dict(row)
 a=APPS[appid];return {'version':a['version'],'code':a['code'],'size':None,'state':'baseline_unavailable','created':None,'digest':None}

def public_url(appid):
 if not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?',PUBLIC_BASE):
  raise RuntimeError('public_url_not_configured')
 return PUBLIC_BASE+'/download/'+appid

def candidate_url(release_id):
 if not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?',PUBLIC_BASE):
  raise RuntimeError('public_url_not_configured')
 return PUBLIC_BASE+'/download-candidate/'+str(release_id)

def verified_apk_path(row):
 try:
  p=Path(row['file_path']).resolve()
  if STORE in p.parents and p.is_file() and p.stat().st_size==row['size'] and hashlib.sha256(p.read_bytes()).hexdigest()==row['digest']:
   return p
 except OSError:pass
 return None

def external(url,data,headers,timeout=20):
 req=urllib.request.Request(url,data=data,headers=headers,method='POST')
 with urllib.request.urlopen(req,timeout=timeout) as r:return r.status,r.read(1024*1024)

def google_token():
 raw=os.environ.get('FIREBASE_SERVICE_ACCOUNT','')
 if not raw:return None
 try:
  from cryptography.hazmat.primitives import hashes,serialization
  from cryptography.hazmat.primitives.asymmetric import padding
  cfg=json.loads(raw);now=int(time.time());header={'alg':'RS256','typ':'JWT'};claims={'iss':cfg['client_email'],'scope':'https://www.googleapis.com/auth/firebase.messaging','aud':cfg['token_uri'],'iat':now,'exp':now+3500}
  enc=lambda x:base64.urlsafe_b64encode(json.dumps(x,separators=(',',':')).encode()).rstrip(b'=').decode()
  unsigned=enc(header)+'.'+enc(claims);key=serialization.load_pem_private_key(cfg['private_key'].encode(),password=None);sig=key.sign(unsigned.encode(),padding.PKCS1v15(),hashes.SHA256());jwt=unsigned+'.'+base64.urlsafe_b64encode(sig).rstrip(b'=').decode()
  body=urllib.parse.urlencode({'grant_type':'urn:ietf:params:oauth:grant-type:jwt-bearer','assertion':jwt}).encode();status,out=external(cfg['token_uri'],body,{'Content-Type':'application/x-www-form-urlencoded'},15);return json.loads(out)['access_token'],cfg['project_id']
 except Exception:return None

def delivery(release_id,kind):
 with connect() as c:
  c.execute('BEGIN IMMEDIATE')
  row=c.execute('SELECT o.*,r.app,r.version,r.code,r.digest,r.size,r.file_path,r.state AS release_state FROM operations o JOIN releases r ON r.id=o.release_id WHERE o.release_id=? AND o.kind=?',(release_id,kind)).fetchone()
  if not row:return
  # Claim the operation atomically; concurrent clicks or workers cannot send it twice.
  if row['state'] not in ('pending','failed') or row['release_state']!='verified_pending_delivery':return
  active=c.execute('SELECT r.id,r.code FROM active a JOIN releases r ON r.id=a.release_id WHERE a.app=?',(row['app'],)).fetchone()
  if active and active['id']!=release_id and active['code']>=row['code']:return
  p=verified_apk_path(row)
  if p is None:
   c.execute("UPDATE operations SET state='failed',details='apk_unavailable',updated=? WHERE id=?",(int(time.time()),row['id']))
   return
  if kind=='firebase':
   telegram=c.execute("SELECT state,details FROM operations WHERE release_id=? AND kind='telegram'",(release_id,)).fetchone()
   if not telegram or telegram['state']!='sent' or not re.fullmatch(r'message_id=[1-9][0-9]*',telegram['details']):return
   try:public_url(row['app'])
   except RuntimeError:
    c.execute("UPDATE operations SET state='failed',details='public_url_not_configured',updated=? WHERE id=?",(int(time.time()),row['id']))
    return
  claim=c.execute("UPDATE operations SET state='sending',attempts=attempts+1,updated=? WHERE id=? AND state=?",(int(time.time()),row['id'],row['state']))
  if claim.rowcount!=1:return
  if kind=='firebase':
   # Commit this pointer before contacting FCM: a phone can fetch the manifest as soon as it receives a push.
   c.execute('INSERT INTO active VALUES(?,?) ON CONFLICT(app) DO UPDATE SET release_id=excluded.release_id',(row['app'],release_id))
 try:
  if kind=='telegram':
   token=os.environ.get('TELEGRAM_BOT_TOKEN','');chat=os.environ.get('TELEGRAM_CHANNEL','@maydan_alkhabar')
   if not token:raise RuntimeError('telegram_not_configured')
   cap=f"تحديث تطبيق {APPS[row['app']]['name']}\nالإصدار {row['version']} (بناء {row['code']})\n{candidate_url(release_id)}"
   boundary='----ReleaseCenter'+secrets.token_hex(16);data=p.read_bytes();parts=[]
   for name,val in [('chat_id',chat),('caption',cap)]:parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{val}\r\n'.encode())
   parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{row["app"]}-{row["version"]}.apk"\r\nContent-Type: application/vnd.android.package-archive\r\n\r\n'.encode()+data+b'\r\n');parts.append(f'--{boundary}--\r\n'.encode());payload=b''.join(parts)
   status,out=external('https://api.telegram.org/bot'+token+'/sendDocument',payload,{'Content-Type':'multipart/form-data; boundary='+boundary},45)
   try:res=json.loads(out)
   except ValueError:raise TimeoutError('telegram_receipt_missing')
   if not isinstance(res,dict) or not isinstance(res.get('result'),dict):
    if isinstance(res,dict) and res.get('ok') is False:raise RuntimeError('telegram_api_rejected')
    raise TimeoutError('telegram_receipt_missing')
   message_id=res['result'].get('message_id')
   if status!=200 or res.get('ok') is not True:raise TimeoutError('telegram_receipt_missing')
   if type(message_id) is not int or message_id<1:raise TimeoutError('telegram_receipt_missing')
   detail='message_id='+str(message_id)
  else:
   auth=google_token()
   if not auth:raise RuntimeError('firebase_not_configured')
   access,project=auth;topic='release_'+row['app'];payload=json.dumps({'message':{'topic':topic,'notification':{'title':'يتوفر تحديث جديد','body':f"{APPS[row['app']]['name']} {row['version']}"},'data':{'app':row['app'],'version':row['version'],'versionCode':str(row['code']),'downloadUrl':candidate_url(release_id)}}},ensure_ascii=False).encode()
   status,out=external(f'https://fcm.googleapis.com/v1/projects/{project}/messages:send',payload,{'Authorization':'Bearer '+access,'Content-Type':'application/json'},30)
   if status not in (200,201):raise RuntimeError('firebase_api_rejected')
   try:receipt=json.loads(out)
   except ValueError:raise TimeoutError('firebase_receipt_missing')
   if not isinstance(receipt,dict) or not re.fullmatch(r'projects/'+re.escape(project)+r'/messages/[^/]+',str(receipt.get('name',''))):
    raise TimeoutError('firebase_receipt_missing')
   detail='firebase_message_accepted'
  state='sent'
 except (urllib.error.HTTPError,urllib.error.URLError,TimeoutError):state='uncertain';detail='delivery_outcome_uncertain'
 except Exception as e:
  state='failed';detail=str(e) if str(e) in ('telegram_not_configured','firebase_not_configured') else 'delivery_failed'
 with connect() as c:
  c.execute('UPDATE operations SET state=?,details=?,updated=? WHERE release_id=? AND kind=?',(state,detail,int(time.time()),release_id,kind))
  both=c.execute("SELECT COUNT(*) AS n FROM operations WHERE release_id=? AND state='sent'",(release_id,)).fetchone()['n']
  total=c.execute('SELECT COUNT(*) AS n FROM operations WHERE release_id=?',(release_id,)).fetchone()['n']
  if total==2 and both==2:
   c.execute("UPDATE releases SET state='published' WHERE id=?",(release_id,))

def page_dashboard():
 if not authed():return shell('تسجيل الدخول','<section class="notice login"><h1>مركز إدارة إصدارات التطبيقات</h1><p>دخول المالك فقط</p><form method="post" action="/login"><input type="hidden" name="csrf" value="'+csrf()+'"><input type="password" name="password" autocomplete="current-password" required><button>دخول</button></form></section>'),200
 cards=[]
 with connect() as c:ops=[dict(x) for x in c.execute('SELECT o.*,r.app,r.version,r.code FROM operations o JOIN releases r ON r.id=o.release_id ORDER BY o.updated DESC LIMIT 50')]
 for key,a in APPS.items():
  rel=current(key);status={'published':'منشور','reference':'مرجع محفوظ دون إعلان','baseline_unavailable':'الإصدار المرجعي معروف؛ ملفه غير مرفوع إلى الأرشيف بعد','verified':'تم التحقق','queued':'قيد التسليم','verified_pending_delivery':'متاح للتحميل؛ تأكيد الإشعار قيد المتابعة'} .get(rel['state'],rel['state']);link=f'<p><a href="/download/{key}">تحميل الإصدار الحالي</a></p>' if rel.get('digest') else ''
  form='' if a.get('fixed') else f'<form method="post" action="/upload/{key}" enctype="multipart/form-data"><input type="hidden" name="csrf" value="{csrf()}"><label>رفع APK جديد — حتى 20 MiB</label><input type="file" name="apk" accept=".apk,application/vnd.android.package-archive" required><button>تحقق ثم نشر</button></form>'
  seed_form=''
  if not rel.get('digest'):
   seed_form=f'<form method="post" action="/seed-reference/{key}" enctype="multipart/form-data"><input type="hidden" name="csrf" value="{csrf()}"><label>حفظ الملف المرجعي الحالي بعد مطابقة بصمته بدقة</label><input type="file" name="apk" accept=".apk,application/vnd.android.package-archive" required><button>حفظ كمرجع دون إعلان</button></form>'
  release_detail=''
  if rel.get('digest'):
   stamp=time.strftime('%Y-%m-%d %H:%M UTC',time.gmtime(rel['created']));release_detail=f'<p>الحجم: {rel["size"]:,} بايت • SHA-256: <span dir="ltr">{html.escape(rel["digest"][:20])}…</span></p><p>التوقيع: <span class="good">متحقق رسمياً</span> • آخر تحديث: {stamp}</p>'
   with connect() as c: states={r['kind']:r['state'] for r in c.execute('SELECT kind,state FROM operations WHERE release_id=?',(rel['id'],))}
  else:states={}
  tg=states.get('telegram','غير مطلوب للنسخة المرجعية' if rel['state']=='reference' else 'غير متاح بعد');fb=states.get('firebase','غير مطلوب للنسخة المرجعية' if rel['state']=='reference' else 'غير متاح بعد')
  cards.append(f'<article><div class="tag">{html.escape(a["icon"])}　{"نسخة نهائية ثابتة" if a.get("fixed") else "قابل للتحديث"}</div><h2>{html.escape(a["name"])}</h2><p dir="ltr">{html.escape(a["package"])}</p><p>الحالي: {html.escape(str(rel["version"]))} • VersionCode {html.escape(str(rel["code"]))}</p><p>الحالة: {html.escape(status)}</p>{release_detail}<p>Telegram: {html.escape(tg)} • Firebase: {html.escape(fb)}</p>{link}{seed_form}{form}</article>')
 rows=''.join(f'<tr><td>{html.escape(APPS[o["app"]]["name"])}</td><td>{html.escape(o["version"])} / {o["code"]}</td><td>{html.escape(o["kind"])}</td><td>{html.escape(o["state"])} — {html.escape(o["details"])}</td><td>{o["attempts"]}</td><td>{"<form method=post action=/retry/"+str(o["release_id"])+"/"+html.escape(o["kind"])+"><input type=hidden name=csrf value="+csrf()+"><button>إعادة المحاولة</button></form>" if o["state"] in ("failed","uncertain") else "—"}</td></tr>' for o in ops)
 notices=''.join(f'<p class="notice">{html.escape(message)}</p>' for message in get_flashed_messages())
 content='<header><h1>مركز إدارة إصدارات التطبيقات</h1><form method="post" action="/logout"><input type="hidden" name="csrf" value="'+csrf()+'"><button>خروج</button></form></header>'+notices+'<section class="notice">فحص شهادة Android الرسمي، تثبيت غير قابل للاستبدال، سجل تدقيق، ونشر منفصل لكل تطبيق. الإصدارات لا تُقبل إلا بعد اجتياز اسم الحزمة والشهادة ورقم البناء.</section><div class="grid">'+''.join(cards)+'</div><section class="notice"><h2>سجل العمليات</h2><div style="overflow-x:auto"><table><thead><tr><th>التطبيق</th><th>الإصدار/البناء</th><th>القناة</th><th>الحالة</th><th>محاولات</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div></section>'
 return shell('مركز إدارة إصدارات التطبيقات',content),200

@app.get('/healthz')
def health():return {'status':'ok','storage_writable':os.access(BASE,os.W_OK),'verifier_configured':bool(os.environ.get('APKSIGNER'))},200
@app.get('/')
def index():return page_dashboard()
@app.post('/login')
def login():
 check_csrf();bucket=str(request.remote_addr or 'unknown')+':'+str(int(time.time())//900)
 with connect() as c:
  count=c.execute('SELECT count FROM login_rate WHERE bucket=?',(bucket,)).fetchone();n=count['count'] if count else 0
  if n>=8:abort(429)
  c.execute('INSERT INTO login_rate VALUES(?,1) ON CONFLICT(bucket) DO UPDATE SET count=count+1',(bucket,))
  for old in c.execute('SELECT bucket FROM login_rate').fetchall():
   try:slot=int(old['bucket'].rsplit(':',1)[1])
   except Exception:continue
   if slot<int(time.time())//900-4:c.execute('DELETE FROM login_rate WHERE bucket=?',(old['bucket'],))
 configured=os.environ.get('ADMIN_PASSWORD','');given=request.form.get('password','')
 if not configured or not hmac.compare_digest(given.encode(),configured.encode()):time.sleep(.4);abort(401)
 session.clear();session['ok']=True;session['csrf']=secrets.token_urlsafe(32);session.permanent=True;return redirect('/')
@app.post('/logout')
def logout():
 if not authed():return redirect('/')
 check_csrf();session.clear();return redirect('/')

@app.post('/seed-reference/<appid>')
def seed_reference(appid):
 if not authed():abort(401)
 check_csrf()
 if appid not in APPS:abort(404)
 cfg=APPS[appid]
 f=request.files.get('apk')
 if not f or not f.filename.lower().endswith('.apk'):
  flash('اختر ملف APK صالحاً.');return redirect('/')
 data=f.stream.read(MAX+1)
 if len(data)!=cfg.get('bytes') or hashlib.sha256(data).hexdigest()!=cfg.get('digest'):
  flash('هذا الملف لا يطابق النسخة المرجعية المحفوظة؛ لم يُعتمد.');return redirect('/')
 try:info=inspect_apk(data)
 except AuditError:
  flash('فشل فحص APK المرجعي أو توقيعه.');return redirect('/')
 if (info['package']!=cfg['package'] or info['version']!=cfg['version'] or
     info['code']!=cfg['code'] or info['sha256']!=cfg['digest'] or
     info['bytes']!=cfg['bytes'] or not info.get('v2_verified')):
  flash('بيانات الملف لا تطابق بيانات الإصدار المرجعي؛ لم يُعتمد.');return redirect('/')
 if not cfg.get('fixed') and info['certificate_sha256']!=[cfg['signer']]:
  flash('شهادة التوقيع لا تطابق المرجع؛ لم يُعتمد.');return redirect('/')
 sdk=cross_check(data,os.environ.get('APKSIGNER'))
 if sdk.get('sdk_result')!='sdk_and_v2_verified' or sdk.get('sdk_verified') is not True:
  flash('لم يكتمل تحقق apksigner الرسمي؛ لم يُعتمد الملف.');return redirect('/')
 signer=info['certificate_sha256'][0]
 target=STORE/appid/(cfg['digest']+'.apk');target.parent.mkdir(mode=0o700,exist_ok=True)
 with connect() as c:
  active=c.execute('SELECT r.digest FROM active a JOIN releases r ON r.id=a.release_id WHERE a.app=?',(appid,)).fetchone()
  if active:
   if active['digest']==cfg['digest']:
    flash('الإصدار المرجعي محفوظ بالفعل؛ لم يُرسل أي إعلان أو إشعار.')
   else:
    flash('يوجد إصدار حالي مختلف؛ لم يتم استبداله بالنسخة المرجعية.')
   return redirect('/')
  used=c.execute('SELECT COALESCE(SUM(size),0) AS bytes,COUNT(*) AS n FROM releases').fetchone()
  if used['bytes']+len(data)>ARCHIVE_QUOTA or used['n']>=64:
   flash('وصل الأرشيف إلى سعته الآمنة؛ لم يُحذف أي إصدار محفوظ.');return redirect('/')
 try:
  fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o400)
  with os.fdopen(fd,'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
  dirfd=os.open(target.parent,os.O_RDONLY|os.O_DIRECTORY)
  try:os.fsync(dirfd)
  finally:os.close(dirfd)
 except FileExistsError:
  flash('الملف المرجعي موجود في الأرشيف؛ لم يُرسل إعلان أو إشعار.');return redirect('/')
 try:
  with connect() as c:
   c.execute('BEGIN IMMEDIATE')
   # Recheck under the write lock so a concurrent reference import cannot replace an active release.
   active=c.execute('SELECT r.digest FROM active a JOIN releases r ON r.id=a.release_id WHERE a.app=?',(appid,)).fetchone()
   if active:
    c.rollback();target.unlink(missing_ok=True)
    flash('تغير الإصدار الحالي أثناء العملية؛ لم يتم استبداله.');return redirect('/')
   c.execute("INSERT INTO releases(app,version,code,digest,size,signer,file_path,state,created) VALUES(?,?,?,?,?,?,?,?,?)",(appid,cfg['version'],cfg['code'],cfg['digest'],cfg['bytes'],signer,str(target),'reference',int(time.time())))
   rid=c.execute('SELECT id FROM releases WHERE digest=?',(cfg['digest'],)).fetchone()['id']
   c.execute('INSERT INTO active(app,release_id) VALUES(?,?)',(appid,rid));c.commit()
 except sqlite3.IntegrityError:
  target.unlink(missing_ok=True);flash('النسخة المرجعية مسجلة مسبقاً أو يوجد تعارض؛ لم يُرسل إعلان.');return redirect('/')
 except Exception:
  target.unlink(missing_ok=True);raise
 flash('حُفظ الإصدار المرجعي بعد التحقق. لم يُرسل إعلان Telegram أو إشعار Firebase.')
 return redirect('/')

@app.post('/upload/<appid>')
def upload(appid):
 if not authed():abort(401)
 check_csrf()
 if appid not in APPS:abort(404)
 if APPS[appid].get('fixed'):abort(403)
 f=request.files.get('apk')
 if not f or not f.filename.lower().endswith('.apk'):flash('اختر ملف APK صالحاً.');return redirect('/')
 data=f.stream.read(MAX+1)
 if not 1024<=len(data)<=MAX:flash('حجم الملف يتجاوز الحد المسموح.');return redirect('/')
 try:info=inspect_apk(data)
 except AuditError:flash('فشل فحص APK أو توقيعه.');return redirect('/')
 cfg=APPS[appid]
 if info['package']!=cfg['package'] or info['certificate_sha256']!=[cfg['signer']]:flash('اسم الحزمة أو شهادة التوقيع لا تطابق المرجع.');return redirect('/')
 sdk=cross_check(data,os.environ.get('APKSIGNER'))
 if sdk.get('sdk_result')!='sdk_and_v2_verified' or sdk.get('sdk_verified') is not True:flash('لم يكتمل تحقق apksigner الرسمي؛ لم يُنشر الملف.');return redirect('/')
 old=current(appid)
 if info['code']<=int(old['code']):flash('VersionCode قديم أو مكرر.');return redirect('/')
 digest=hashlib.sha256(data).hexdigest();target=STORE/appid/(digest+'.apk');target.parent.mkdir(mode=0o700,exist_ok=True)
 with connect() as c:
  pending=c.execute("SELECT 1 FROM releases WHERE app=? AND state='verified_pending_delivery' LIMIT 1",(appid,)).fetchone()
  if pending:flash('يوجد إصدار لهذا التطبيق بانتظار اكتمال التسليم؛ لم يبدأ نشر إصدار آخر.');return redirect('/')
  used=c.execute('SELECT COALESCE(SUM(size),0) AS bytes,COUNT(*) AS n FROM releases').fetchone()
  if used['bytes']+len(data)>ARCHIVE_QUOTA or used['n']>=64:flash('وصل الأرشيف إلى سعته الآمنة؛ لم يُحذف أي إصدار محفوظ.');return redirect('/')
 try:
  fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o400)
  with os.fdopen(fd,'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
  dirfd=os.open(target.parent,os.O_RDONLY|os.O_DIRECTORY)
  try:os.fsync(dirfd)
  finally:os.close(dirfd)
 except FileExistsError:flash('الملف موجود مسبقاً؛ لم يتكرر النشر.');return redirect('/')
 with connect() as c:
  try:
   c.execute('BEGIN IMMEDIATE');c.execute("INSERT INTO releases(app,version,code,digest,size,signer,file_path,state,created) VALUES(?,?,?,?,?,?,?,?,?)",(appid,info['version'],info['code'],digest,len(data),info['certificate_sha256'][0],str(target),'verified_pending_delivery',int(time.time())));rid=c.execute('SELECT id FROM releases WHERE digest=?',(digest,)).fetchone()['id'];c.execute("INSERT INTO operations(release_id,kind,state,updated) VALUES(?,?,'pending',?)",(rid,'telegram',int(time.time())));c.execute("INSERT INTO operations(release_id,kind,state,updated) VALUES(?,?,'pending',?)",(rid,'firebase',int(time.time())));c.commit()
  except sqlite3.IntegrityError:c.rollback();target.unlink(missing_ok=True);flash('رقم البناء أو الملف مكرر؛ لم يُنشر.');return redirect('/')
  except Exception:c.rollback();target.unlink(missing_ok=True);raise
 delivery(rid,'telegram');delivery(rid,'firebase');flash('اجتاز الملف الفحوص وحُفظ. يُتاح الإصدار للتطبيق بعد تأكيد نشره على Telegram وقبل إرسال إشعار Firebase. راجع سجل العمليات لمعرفة النتيجة.');return redirect('/')

@app.post('/retry/<int:rid>/<kind>')
def retry(rid,kind):
 if not authed():abort(401)
 check_csrf()
 if kind not in ('telegram','firebase'):abort(404)
 with connect() as c:r=c.execute('SELECT state FROM operations WHERE release_id=? AND kind=?',(rid,kind)).fetchone()
 if not r or r['state']=='sent':abort(404)
 if r['state']=='uncertain':flash('النتيجة غير مؤكدة؛ راجع القناة/سجل FCM يدوياً قبل الإعادة لتجنب التكرار.');return redirect('/')
 delivery(rid,kind)
 if kind=='telegram':delivery(rid,'firebase')
 return redirect('/')

@app.get('/download-candidate/<int:rid>')
def download_candidate(rid):
 with connect() as c:r=c.execute('SELECT * FROM releases WHERE id=? AND state IN (\'verified_pending_delivery\',\'published\')',(rid,)).fetchone()
 if not r:abort(404)
 p=verified_apk_path(r)
 if p is None:abort(404)
 return send_file(p,as_attachment=True,download_name=f"{r['app']}-{r['version']}.apk",mimetype='application/vnd.android.package-archive',conditional=True,max_age=0)
@app.get('/download/<appid>')
def download(appid):
 if appid not in APPS:abort(404)
 rel=current(appid)
 if not rel.get('digest'):abort(404)
 p=verified_apk_path(rel)
 if p is None:abort(404)
 return send_file(p,as_attachment=True,download_name=f'{appid}-{rel["version"]}.apk',mimetype='application/vnd.android.package-archive',conditional=True,max_age=0)
@app.get('/api/releases/<appid>')
def manifest(appid):
 if appid not in APPS:abort(404)
 rel=current(appid)
 if not rel.get('digest'):return {'available':False,'app':appid,'currentVersion':APPS[appid]['version'],'versionCode':APPS[appid]['code']},404
 try:download_url=public_url(appid)
 except RuntimeError:return {'available':False,'error':'public_url_not_configured'},503
 return {'available':True,'app':appid,'package':APPS[appid]['package'],'version':rel['version'],'versionCode':rel['code'],'size':rel['size'],'sha256':rel['digest'],'url':download_url},200

@app.errorhandler(401)
def unauth(e):return shell('تعذر الدخول','<section class="notice"><h1>تعذر الدخول</h1><p>بيانات الدخول غير صحيحة أو لم تُضبط في إعدادات الخدمة.</p><a href="/">العودة</a></section>'),401
@app.errorhandler(413)
def too_large(e):return shell('حجم الملف','<section class="notice">الحد الأقصى للملف 20 MiB.</section>'),413
if __name__=='__main__':
 if not os.environ.get('ADMIN_PASSWORD') or len(os.environ.get('SESSION_SECRET',''))<32:raise SystemExit('ADMIN_PASSWORD and a 32+ char SESSION_SECRET must be configured')
 app.run(host='0.0.0.0',port=int(os.environ.get('PORT','8080')))
