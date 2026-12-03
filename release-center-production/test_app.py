import hashlib, os, re, sys, tempfile, unittest, importlib.util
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

if __name__=='__main__':unittest.main(verbosity=2)
