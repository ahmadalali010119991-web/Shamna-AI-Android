"""Regression tests for regional discovery, independent attribution, and resume."""
import unittest
from language_portraits import BASE_EDITIONS,preferred_editions,collect

class RegionalDiscoveryTests(unittest.TestCase):
    def test_regional_languages_are_added_without_repeating_base(self):
        self.assertEqual(preferred_editions({'country':'سورية'}),BASE_EDITIONS)
        self.assertIn('ja',preferred_editions({'country':'اليابان'}))
        self.assertIn('id',preferred_editions({'country':'إندونيسيا'}))
        self.assertIn('fa',preferred_editions({'country':'إيران'}))
        self.assertIn('pt',preferred_editions({'country':'البرازيل'}))
        langs=preferred_editions({'country':'فنلندا'})
        self.assertEqual(len(langs),len(set(langs)))
        self.assertIn('fi',langs)

    def test_completed_base_editions_not_requeried_and_source_gate_retained(self):
        person={'id':'p001','country':'اليابان','title':'Test Name','name':'اسم'}
        completed={('Q1',lang) for lang in BASE_EDITIONS}
        calls=[]
        added=[]
        def api(host,**kw):
            calls.append((host,kw))
            if host=='www.wikidata.org':
                return {'entities':{'Q1':{'sitelinks':{'jawiki':{'title':'Test Name'}}}}}
            if kw['prop']=='pageprops|pageimages':
                return {'query':{'pages':{'1':{'title':'Test Name','pageprops':{'wikibase_item':'Q1'},'pageimage':'Portrait.jpg'}}}}
            return {'query':{'pages':{'1':{'title':'File:Portrait.jpg','imagerepository':'shared'}}}}
        collect([person],{'p001':'Q1'},{},api,
                lambda **kw:[{'title':'File:Portrait.jpg'}],
                lambda page,**kw: {'source':'test-source'},
                lambda page,names:None,lambda page:True,set(),
                lambda p,m:added.append(m),lambda:False,completed)
        self.assertEqual([host for host,_ in calls],['www.wikidata.org','ja.wikipedia.org','ja.wikipedia.org'])
        self.assertEqual(added,[])
        self.assertIn(('Q1','ja'),completed)

if __name__=='__main__':
    unittest.main()
