import unittest
from solo_catalog import apply_source_holds

class SourceHoldTest(unittest.TestCase):
    def test_unresolved_source_conflicts_not_selectable(self):
        flagged=dict(id='bad',source='https://example.com/bad',sourceMetadataPassed=False,sourceReview='live audit flagged; hold for review',soloScreen='single-frontal-no-separate-profile')
        incomplete=dict(id='incomplete',source='https://example.com/crop',sourceMetadataPassed=False,editorialSoloVerified=True,soloScreen='editorial-original-single-person')
        resolved=dict(id='resolved',sourceMetadataPassed=True,sourceReview='exact source-specific resolution',soloScreen='editorial-original-single-person')
        candidate=dict(id='candidate',soloScreen='single-frontal-no-separate-profile')
        report={'groups':[{'id':'p001','variants':[flagged,incomplete,resolved,candidate],'legacy':[]},{'id':'p002','variants':[],'legacy':[]}]}
        holds=apply_source_holds(report)
        self.assertEqual([x['id'] for x in holds],['bad','incomplete'])
        self.assertEqual([x['id'] for x in report['groups'][0]['variants']],['resolved','candidate'])
        self.assertEqual(report['newPhotos'],2)
        self.assertEqual(report['legacy'],2)
        self.assertEqual(report['peopleWithNew'],1)
        self.assertEqual(report['coverage'],{'p001':2,'p002':0})
        self.assertTrue(all(x['soloExcluded'] and not x['editorialSoloVerified'] for x in report['groups'][0]['legacy']))
    def test_resolved_source_keeps_reviewed_crop(self):
        v=dict(id='reviewed',sourceMetadataPassed=True,editorialSoloVerified=True,soloScreen='editorial-original-single-person')
        report={'groups':[{'id':'p001','variants':[v],'legacy':[]}]}
        self.assertEqual(apply_source_holds(report),[])
        self.assertEqual(report['newPhotos'],1)
        self.assertTrue(v['editorialSoloVerified'])
if __name__=='__main__':unittest.main()
