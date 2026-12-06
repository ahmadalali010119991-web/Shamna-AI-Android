import hashlib, json, os, re, sys, tempfile, unittest, importlib.util
from unittest.mock import patch
sys.path.insert(0,os.path.dirname(__file__))
ROOT=tempfile.TemporaryDirectory(prefix='release-center-tests-')
os.environ['DATA_DIR']=ROOT.name
os.environ['SESSION_SECRET']='test-session-secret-with-more-than-32-characters'
os.environ['ADMIN_PASSWORD']='test-only-admin-password'
spec=importlib.util.spec_from_file_location('release_prod_app',os.path.join(os.path.dirname(__file__),'app.py'))
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)

class ProductionPanelTests(unittest.TestCase):
 def setUp(self):
  self.client=mod.app.test_client()
  with mod.connect() as c:
   c.execute('DELETE FROM operations');c.execute('DELETE FROM active');c.execute('DELETE FROM releases');c.execute('DELETE FROM login_rate')
  mod.PUBLIC_BASE='https://release-center.test'
 def test_db_connection_commits_success_and_rolls_back_failure(self):
  with mod.connect() as c:c.execute("INSERT INTO login_rate VALUES('commit-check',1)")
  with mod.connect() as c:self.assertEqual(c.execute("SELECT count FROM login_rate WHERE bucket='commit-check'").fetchone()[0],1)
  with self.assertRaises(RuntimeError):
   with mod.connect() as c:c.execute("UPDATE login_rate SET count=2 WHERE bucket='commit-check'");raise RuntimeError('rollback-check')
  with mod.connect() as c:self.assertEqual(c.execute("SELECT count FROM login_rate WHERE bucket='commit-check'").fetchone()[0],1)
 def csrf(self):
  r=self.client.get('/',base_url='https://release-center.test')
  self.assertEqual(r.status_code,200)
  token=re.search(rb'name="csrf" value="([^"]+)"',r.data).group(1).decode()
  return token
 def login(self):
  token=self.csrf()
  r=self.client.post('/login',data={'csrf':token,'password':'test-only-admin-password'},base_url='https://release-center.test')
  self.assertEqual(r.status_code,302)
 def test_health_is_read_only(self):
  r=self.client.get('/healthz')
  self.assertEqual(r.status_code,200);self.assertEqual(r.json['status'],'ok')
 def test_dashboard_requires_login_and_sets_security_headers(self):
  r=self.client.get('/',base_url='https://release-center.test')
  self.assertEqual(r.status_code,200);self.assertIn('دخول المالك فقط'.encode(),r.data)
  self.assertEqual(r.headers['X-Frame-Options'],'DENY');self.assertIn('no-store',r.headers['Cache-Control'])
 def test_upload_api_requires_login(self):
  r=self.client.post('/upload/midan',data={'csrf':'invalid'},base_url='https://release-center.test')
  self.assertEqual(r.status_code,401)
 def test_reference_seed_requires_login(self):
  r=self.client.post('/seed-reference/midan',data={'csrf':'invalid'},base_url='https://release-center.test')
  self.assertEqual(r.status_code,401)
 def test_reference_seed_rejects_nonmatching_file_without_creating_records(self):
  self.login();token=re.search(rb'name="csrf" value="([^"]+)"',self.client.get('/',base_url='https://release-center.test').data).group(1).decode()
  r=self.client.post('/seed-reference/midan',data={'csrf':token,'apk':( __import__('io').BytesIO(b'x'*2048),'wrong.apk')},content_type='multipart/form-data',base_url='https://release-center.test')
  self.assertEqual(r.status_code,302)
  with mod.connect() as c:
   self.assertEqual(c.execute('SELECT COUNT(*) FROM releases').fetchone()[0],0)
   self.assertEqual(c.execute('SELECT COUNT(*) FROM operations').fetchone()[0],0)
 def test_reference_seed_is_archived_without_notifications_or_telegram_operations(self):
  self.login();token=re.search(rb'name="csrf" value="([^"]+)"',self.client.get('/',base_url='https://release-center.test').data).group(1).decode()
  cfg=mod.APPS['midan'];data=b'a'*cfg['bytes']
  info={'package':cfg['package'],'version':cfg['version'],'code':cfg['code'],'sha256':cfg['digest'],'bytes':cfg['bytes'],'v2_verified':True,'certificate_sha256':[cfg['signer']]}
  verified={'sdk_verified':True,'sdk_result':'sdk_and_v2_verified'}
  with patch.object(mod.hashlib,'sha256',return_value=type('Hash',(),{'hexdigest':lambda self:cfg['digest']})()),patch.object(mod,'inspect_apk',return_value=info),patch.object(mod,'cross_check',return_value=verified):
   r=self.client.post('/seed-reference/midan',data={'csrf':token,'apk':( __import__('io').BytesIO(data),'reference.apk')},content_type='multipart/form-data',base_url='https://release-center.test')
  self.assertEqual(r.status_code,302)
  rel=mod.current('midan')
  self.assertEqual(rel['state'],'reference');self.assertEqual(rel['digest'],cfg['digest'])
  self.assertEqual(self.client.get('/api/releases/midan').status_code,200)
  with mod.connect() as c:
   self.assertEqual(c.execute('SELECT COUNT(*) FROM operations').fetchone()[0],0)
   self.assertEqual(c.execute('SELECT COUNT(*) FROM active').fetchone()[0],1)
 def test_second_release_is_blocked_while_first_is_pending(self):
  self.login();token=re.search(rb'name="csrf" value="([^"]+)"',self.client.get('/',base_url='https://release-center.test').data).group(1).decode()
  with mod.connect() as c:c.execute("INSERT INTO releases(app,version,code,digest,size,signer,file_path,state,created) VALUES('midan','1.3.13',17,?,1,?,'/unused','verified_pending_delivery',1)",('a'*64,mod.APPS['midan']['signer']))
  cfg=mod.APPS['midan'];info={'package':cfg['package'],'version':'1.3.14','code':18,'certificate_sha256':[cfg['signer']]};verified={'sdk_verified':True,'sdk_result':'sdk_and_v2_verified'}
  with patch.object(mod,'inspect_apk',return_value=info),patch.object(mod,'cross_check',return_value=verified):
   r=self.client.post('/upload/midan',data={'csrf':token,'apk':(__import__('io').BytesIO(b'x'*2048),'candidate.apk')},content_type='multipart/form-data',base_url='https://release-center.test')
  self.assertEqual(r.status_code,302)
  with mod.connect() as c:self.assertEqual(c.execute('SELECT COUNT(*) FROM releases').fetchone()[0],1)
 def test_bad_password_rejected(self):
  token=self.csrf();r=self.client.post('/login',data={'csrf':token,'password':'wrong'},base_url='https://release-center.test')
  self.assertEqual(r.status_code,401)
 def test_csrf_required_for_login(self):
  r=self.client.post('/login',data={'password':'test-only-admin-password'},base_url='https://release-center.test')
  self.assertEqual(r.status_code,400)
 def test_current_releases_and_nonexistent_download(self):
  r=self.client.get('/api/releases/midan');self.assertEqual(r.status_code,404)
  self.assertEqual(self.client.get('/download/dallalna').status_code,404)
 def test_dallalna_is_fixed_even_when_authenticated(self):
  self.login();token=re.search(rb'name="csrf" value="([^"]+)"',self.client.get('/',base_url='https://release-center.test').data).group(1).decode()
  r=self.client.post('/upload/dallalna',data={'csrf':token},base_url='https://release-center.test')
  self.assertEqual(r.status_code,403)
 def test_unknown_app_rejected(self):
  self.assertEqual(self.client.get('/api/releases/not-an-app').status_code,404)

 def fixture_release(self,code,active=False,telegram=False):
  data=('fake-test-only-apk-'+str(code)).encode()*80
  digest=hashlib.sha256(data).hexdigest()
  path=mod.STORE/(digest+'.apk')
  path.write_bytes(data)
  with mod.connect() as c:
   rid=c.execute("INSERT INTO releases(app,version,code,digest,size,signer,file_path,state,created) VALUES('midan',?,?,?,?,?,?,?,1)",(str(code),code,digest,len(data),mod.APPS['midan']['signer'],str(path),'reference' if active else 'verified_pending_delivery')).lastrowid
   if active:c.execute("INSERT INTO active VALUES('midan',?)",(rid,))
   else:
    c.execute("INSERT INTO operations(release_id,kind,state,details,updated) VALUES(?,'telegram',?,?,1)",(rid,'sent' if telegram else 'pending','message_id=1234' if telegram else ''))
    c.execute("INSERT INTO operations(release_id,kind,state,updated) VALUES(?,'firebase','pending',1)",(rid,))
  return rid,path,data

 def test_firebase_never_runs_before_telegram_receipt(self):
  self.fixture_release(16,active=True)
  rid,_,_=self.fixture_release(17)
  with patch.object(mod,'external') as external:
   mod.delivery(rid,'firebase')
   external.assert_not_called()
  self.assertEqual(self.client.get('/api/releases/midan').json['versionCode'],16)

 def test_manifest_and_exact_download_are_available_at_fcm_send(self):
  self.fixture_release(16,active=True)
  rid,_,wanted=self.fixture_release(17,telegram=True)
  calls=[]
  def send(url,data,headers,timeout):
   calls.append(url)
   self.assertEqual(json.loads(data)['message']['topic'],'release_midan')
   self.assertEqual(self.client.get('/api/releases/midan').json['versionCode'],17)
   resp=self.client.get('/download/midan')
   self.assertEqual(resp.data,wanted)
   resp.close()
   return 200,b'{"name":"projects/test/messages/123"}'
  with patch.object(mod,'google_token',return_value=('fake','test')),patch.object(mod,'external',side_effect=send):
   mod.delivery(rid,'firebase')
   mod.delivery(rid,'firebase')
  self.assertEqual(len(calls),1)
  self.assertEqual(mod.current('midan')['state'],'published')

 def test_corrupt_apk_neither_activated_nor_notified(self):
  self.fixture_release(16,active=True)
  rid,path,_=self.fixture_release(17,telegram=True)
  path.write_bytes(b'wrong')
  with patch.object(mod,'external') as external:
   mod.delivery(rid,'firebase')
   external.assert_not_called()
  self.assertEqual(self.client.get('/api/releases/midan').json['versionCode'],16)
  self.assertEqual(self.client.get('/download-candidate/'+str(rid)).status_code,404)

 def test_missing_fcm_receipt_is_not_retried_or_represented_as_sent(self):
  rid,_,_=self.fixture_release(17,telegram=True)
  with patch.object(mod,'google_token',return_value=('fake','test')),patch.object(mod,'external',return_value=(200,b'{}')) as external:
   mod.delivery(rid,'firebase')
   mod.delivery(rid,'firebase')
   external.assert_called_once()
  with mod.connect() as c:
   self.assertEqual(c.execute("SELECT state FROM operations WHERE release_id=? AND kind='firebase'",(rid,)).fetchone()[0],'uncertain')
  self.assertEqual(self.client.get('/api/releases/midan').json['versionCode'],17)

 def test_older_candidate_cannot_replace_the_active_newer_release(self):
  self.fixture_release(18,active=True)
  rid,_,_=self.fixture_release(17,telegram=True)
  with patch.object(mod,'external') as external:
   mod.delivery(rid,'firebase')
   external.assert_not_called()
  self.assertEqual(self.client.get('/api/releases/midan').json['versionCode'],18)

if __name__=='__main__':unittest.main(verbosity=2)
