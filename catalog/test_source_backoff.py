import unittest
from source_backoff import fetch_json, SourceCooldown, retry_seconds
from urllib.error import HTTPError

class SourceBackoffTests(unittest.TestCase):
 def run_seq(self,seq,deadline=200,attempts=4):
  delays=[];clock=[0];calls=[]
  def sleep(n):delays.append(n);clock[0]+=n
  def op():
   calls.append(1)
   x=seq.pop(0)
   if isinstance(x,Exception):raise x
   return x
  try:
   result=fetch_json(op,deadline=deadline,clock=lambda:clock[0],wall=lambda:0,sleep=sleep,attempts=attempts)
   return result,delays,len(calls)
  except SourceCooldown:
   return 'deferred',delays,len(calls)
 def test_maxlag_retry(self):
  self.assertEqual(self.run_seq([(b'{"error":{"code":"maxlag"}}',{'Retry-After':'12'}),(b'{"query":{}}',{})]),({'query':{}},[12],2))
 def test_http429_respects_header(self):
  self.assertEqual(self.run_seq([HTTPError('https://commons.wikimedia.org',429,'',{'Retry-After':'8'},None),(b'{"query":{}}',{})]),({'query':{}},[8],2))
 def test_persistent_cooldown(self):
  self.assertEqual(self.run_seq([(b'{"error":{"code":"maxlag"}}',{})]*4),('deferred',[5,10,20],4))
 def test_deadline_no_early_retry(self):
  self.assertEqual(self.run_seq([(b'{"error":{"code":"maxlag"}}',{'Retry-After':'90'})],deadline=50),('deferred',[],1))
 def test_http_date(self):
  self.assertEqual(retry_seconds('Thu, 01 Jan 1970 00:01:00 GMT',0),60)
 def test_nontransient_error(self):
  with self.assertRaisesRegex(ValueError,'badvalue'):
   self.run_seq([(b'{"error":{"code":"badvalue"}}',{})])
if __name__=='__main__':unittest.main()
