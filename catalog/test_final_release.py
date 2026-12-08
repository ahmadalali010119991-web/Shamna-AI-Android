import tempfile,unittest,pathlib,hashlib
from PIL import Image
from check_final_release import issues

class FinalReleaseTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.path=pathlib.Path(self.tmp.name)
        self.group={'id':'p001','variants':[]}
        self.report={'groups':[self.group]}
        for i in range(5):
            ident='p001-v'+str(i+1)
            im=Image.new('RGB',(1080,1920),(40*i,20*i,10*i))
            im.save(self.path/(ident+'.jpg'))
            im.thumbnail((320,320));im.save(self.path/(ident+'-thumb.jpg'))
            self.group['variants'].append(dict(id=ident,width=1080,height=1920,source='https://commons.wikimedia.org/wiki/File:Test'+str(i)+'.jpg',license='CC BY 4.0',author="Fixture",sourceEvidence="Test photographer caption",sha256=hashlib.sha256((self.path/(ident+".jpg")).read_bytes()).hexdigest(),thumbSha256=hashlib.sha256((self.path/(ident+"-thumb.jpg")).read_bytes()).hexdigest(),sourceMetadataPassed=True,editorialCompositionVerified=True))
    def tearDown(self):
        self.tmp.cleanup()
    def result(self):
        return issues(self.report,self.path,{'p001'})
    def test_complete_metadata_and_distinct_assets_pass(self):
        self.assertTrue(self.result()['ready'])
    def test_missing_slot_blocks(self):
        self.group['variants'].pop()
        r=self.result()
        self.assertFalse(r['ready']);self.assertEqual(r['missing'],1)
    def test_missing_source_review_blocks(self):
        self.group['variants'][0]['sourceMetadataPassed']=False
        self.assertEqual(self.result()['sourcePending'],1)
        self.assertFalse(self.result()['ready'])
    def test_missing_composition_review_blocks(self):
        self.group['variants'][0]['editorialCompositionVerified']=False
        self.assertFalse(self.result()['ready'])
    def test_duplicate_photo_bytes_block(self):
        (self.path/'p001-v2.jpg').write_bytes((self.path/'p001-v1.jpg').read_bytes())
        self.assertFalse(self.result()['ready'])
    def test_synthetic_not_silently_counted(self):
        self.group['variants'][0]['synthetic']=True
        self.assertFalse(self.result()['ready'])
    def test_swapped_thumbnails_block(self):
        (self.path/'p001-v2-thumb.jpg').write_bytes((self.path/'p001-v1-thumb.jpg').read_bytes())
        self.assertFalse(self.result()['ready'])
    def test_missing_review_digest_blocks(self):
        del self.group['variants'][0]['sha256']
        self.assertFalse(self.result()['ready'])
    def test_wrong_seed_blocks(self):
        self.assertFalse(issues(self.report,self.path,{'p002'})['ready'])
if __name__=='__main__':unittest.main()
