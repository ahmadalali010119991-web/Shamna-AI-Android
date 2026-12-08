import hashlib,json,pathlib,tempfile,unittest
from PIL import Image
from reviewed_composition import merge
class CompositionLedgerTest(unittest.TestCase):
    def test_requires_exact_source_bytes_and_confirmed_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)
            for n,sz in [('p001-v1.jpg',(1080,1920)),('p001-v1-thumb.jpg',(108,192))]:
                Image.new('RGB',sz,'white').save(p/n)
            d=dict(id='p001-v1',personId='p001',source='https://example.com/a',license='CC0',width=1080,height=1920,sha256=hashlib.sha256((p/'p001-v1.jpg').read_bytes()).hexdigest(),thumbSha256=hashlib.sha256((p/'p001-v1-thumb.jpg').read_bytes()).hexdigest())
            ledger=p/'ledger.json';ledger.write_text(json.dumps({'approved':[d]}))
            v={k:d[k] for k in ('id','source','license','width','height')}
            r={'groups':[{'id':'p001','variants':[v]}]}
            self.assertEqual(merge(r,p,ledger),0)
            v['sourceMetadataPassed']=True
            self.assertEqual(merge(r,p,ledger),1)
            self.assertTrue(v['editorialCompositionVerified'])
            self.assertFalse(v['editorialIdentityConfirmed'])
            v.pop('editorialCompositionVerified')
            v['source']='https://example.com/b'
            self.assertEqual(merge(r,p,ledger),0)
            v['source']=d['source']
            (p/'p001-v1-thumb.jpg').write_bytes(b'changed')
            self.assertEqual(merge(r,p,ledger),0)
            self.assertNotIn('editorialCompositionVerified',v)
if __name__=='__main__':unittest.main()
