import unittest
from openverse_leads import candidate, run
from source_backoff import SourceCooldown
P=dict(id='p1',country='سورية',name='أحمد مثال',title='Ahmad Example')
R=dict(title='Ahmad Example - portrait',license='by',creator='Example creator',license_url='https://creativecommons.org/licenses/by/4.0/',foreign_landing_url='https://www.flickr.com/photos/example/123',url='https://live.staticflickr.com/example.jpg',width=2400,height=1600,category='photograph',mature=False)
class LeadsTest(unittest.TestCase):
 def test_candidate(self):
  self.assertEqual(candidate(R,P)['status'],'unverified-source-lead')
  for patch in [dict(license='by-nc'),dict(title='Other person'),dict(width=900),dict(foreign_landing_url='https://commons.wikimedia.org/wiki/File:x.jpg'),dict(creator=''),dict(url='http://example.org/a.jpg')]:
   self.assertIsNone(candidate(dict(R,**patch),P))
 def test_no_automatic_approval(self):
  r=run([P],[dict(id='p1',screened=0)],{},lambda n:dict(results=[R]),budget=2)
  self.assertEqual(len(r['leads']),1);self.assertEqual(r['approvedPhotos'],0);self.assertEqual(len(r['completedQueries']),2)
  r2=run([P],[dict(id='p1',screened=0)],r,lambda n: self.fail('Repeated query'),budget=2)
  self.assertEqual(r2['queriesThisRun'],0)
 def test_cooldown_does_not_close_query(self):
  def fetch(n):raise SourceCooldown('429')
  r=run([P],[dict(id='p1',screened=0)],{},fetch)
  self.assertTrue(r['sourceCooldown']);self.assertEqual(r['completedQueries'],[])
if __name__=='__main__':unittest.main()
