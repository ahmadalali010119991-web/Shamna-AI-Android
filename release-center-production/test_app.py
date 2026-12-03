import os, re, sys, tempfile, unittest, importlib.util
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
