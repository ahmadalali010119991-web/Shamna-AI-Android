import unittest
from depicts_evidence import depicts_ids,exact_depiction
def claim(q,rank='normal'):
 return {'rank':rank,'mainsnak':{'datavalue':{'value':{'id':q,'entity-type':'item'}}}}
class DepictsTest(unittest.TestCase):
 def test_exact(self):
  e={'statements':{'P180':[claim('Q123'),claim('Q1234')]}}
  self.assertTrue(exact_depiction(e,'Q123'));self.assertFalse(exact_depiction(e,'Q12'))
 def test_deprecated(self):
  self.assertFalse(exact_depiction({'claims':{'P180':[claim('Q123','deprecated')]}},'Q123'))
 def test_not_depicts(self):
  self.assertFalse(exact_depiction({'claims':{'P921':[claim('Q123')]}},'Q123'))
 def test_numeric(self):
  self.assertEqual(depicts_ids({'statements':{'P180':[{'mainsnak':{'datavalue':{'value':{'numeric-id':123,'entity-type':'item'}}}}]}}),{'Q123'})
 def test_missing(self):
  self.assertEqual(depicts_ids({}),set())
 def test_empty_statements_array(self):
  self.assertEqual(depicts_ids({'statements':[]}),set())
 def test_bad_values(self):
  self.assertEqual(depicts_ids({'statements':{'P180':[None,{'mainsnak':None},{'mainsnak':{'datavalue':None}}]}}),set())
 def test_unknown_snak(self):
  self.assertFalse(exact_depiction({'statements':{'P180':[{'mainsnak':{'snaktype':'somevalue'}}]}},'Q123'))
if __name__=='__main__':unittest.main()
