import unittest
from bulk_portrait_discovery import discover,query_for,interleave
from collections import defaultdict

class BulkDiscoveryTests(unittest.TestCase):
 def test_query_syntax_and_fairness(self):
  self.assertEqual(query_for(['Q1','Q2'],'intitle:portrait'),'haswbstatement:P180=Q1|P180=Q2 filetype:bitmap intitle:portrait')
  with self.assertRaises(ValueError):query_for(['Q1|P31=Q5'],'')
  self.assertEqual(list(interleave({'Q1':[1,2],'Q2':[3]},['Q1','Q2'])),[('Q1',1),('Q2',3),('Q1',2)])

 def run_case(self,partial=False,retry=False):
  people=[dict(id='p1',country='سورية',name='أ'),dict(id='p2',country='مصر',name='ب')]
  pages=[dict(pageid=i,subjects=s) for i,s in [(1,{'Q1'}),(2,{'Q2'}),(3,{'Q1','Q2'}),(4,{'Q1','Q9'}),(5,{'Q1','Q8'})]]
  calls=[];accepted=[];ledger=set()
  def getpages(**kw):calls.append(kw);return pages
  def api(host,**kw):
   return {'entities':{'M'+str(p['pageid']):p for p in pages if not(partial and p['pageid']==2)}}
  def meta(page,allow_source_crop=False):return dict(source=str(page['pageid']),kind='formal')
  def add(p,m):
   if not retry:accepted.append((p['id'],m['source']))
  def durable(g,s):return (g,s) in accepted
  def coverage(g):return sum(i==g for i,_ in accepted)
  n=discover(people,{'p1':'Q1','p2':'Q2'},api,getpages,meta,lambda p:True,lambda e:e['subjects'],lambda extras,*args:extras&{'Q8'},lambda items,q,allowed:items-{q}<=allowed,{},add,lambda:False,durable,coverage,ledger,budget=1)
  self.assertEqual(n,1);self.assertEqual(len(calls),1)
  return accepted,ledger
 def test_exact_subjects_only(self):
  a,l=self.run_case()
  self.assertEqual(a,[('p1','1'),('p2','2'),('p1','5')])
  self.assertEqual(len(l),1)
 def test_partial_or_transient_never_closes_ledger(self):
  self.assertEqual(self.run_case(partial=True),([],set()))
  self.assertEqual(self.run_case(retry=True),([],set()))
if __name__=='__main__':unittest.main()
