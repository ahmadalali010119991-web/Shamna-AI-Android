"""Prove that a fast path cannot reuse changed or newly blocked images."""
import hashlib,json,tempfile,unittest
from pathlib import Path
from PIL import Image
from solo_catalog import approved_screen_cache,SOURCE_EXCLUDED

class ApprovedScreenCacheTest(unittest.TestCase):
    def test_exact_bytes_only(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); ident='cache-test-v1'
            full=root/(ident+'.jpg');thumb=root/(ident+'-thumb.jpg')
            Image.new('RGB',(1920,1080),'gray').save(full)
            Image.new('RGB',(320,180),'gray').save(thumb)
            v=dict(id=ident,source='example-source',license='CC BY 4.0',author='Example',
                   width=1920,height=1080,kind='formal',sourceMetadataPassed=True,
                   editorialCompositionVerified=True,soloScreen='single-frontal-no-separate-profile',
                   sha256=hashlib.sha256(full.read_bytes()).hexdigest(),
                   thumbSha256=hashlib.sha256(thumb.read_bytes()).hexdigest())
            path=root/'baseline.json'
            path.write_text(json.dumps({'groups':[{'id':'p001','variants':[v]}]}))
            report={'groups':[{'id':'p001','variants':[dict(v)]}]}
            self.assertEqual(approved_screen_cache(report,root,path),{ident})
            report['groups'][0]['variants'][0]['license']='CC BY-SA 4.0'
            self.assertEqual(approved_screen_cache(report,root,path),set())
            report['groups'][0]['variants'][0]['license']=v['license']
            SOURCE_EXCLUDED[ident]='test hold'
            try:
                self.assertEqual(approved_screen_cache(report,root,path),set())
            finally:
                del SOURCE_EXCLUDED[ident]
            Image.new('RGB',(320,180),'white').save(thumb)
            self.assertEqual(approved_screen_cache(report,root,path),set())
            self.assertEqual(approved_screen_cache(report,root,root/'missing.json'),set())

if __name__=='__main__':unittest.main()
