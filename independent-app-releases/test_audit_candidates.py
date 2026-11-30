import hashlib
import io
import pathlib
import tempfile
import unittest
from audit_candidates import Reject, save_bytes, valid_candidate, assess, PINS

class Response(io.BytesIO):
    status=200
    def __init__(self,data,**extra):
        super().__init__(data)
        self.headers={"X-Release-Sha256":hashlib.sha256(data).hexdigest(),"X-Release-Verification":"bytes-only","Content-Length":str(len(data)),**extra}

class CandidateTests(unittest.TestCase):
    def save(self,r,expected):
        with tempfile.TemporaryDirectory() as d:
            return save_bytes(r,pathlib.Path(d)/"candidate.apk",expected)
    def test_exact_bytes(self):
        data=b"x"*1024
        self.assertEqual(self.save(Response(data),1024),hashlib.sha256(data).hexdigest())
    def test_wrong_digest(self):
        with self.assertRaises(Reject): self.save(Response(b"x"*1024,**{"X-Release-Sha256":"0"*64}),1024)
    def test_truncated(self):
        with self.assertRaises(Reject): self.save(Response(b"x"*1023,**{"Content-Length":"1024"}),1024)
    def test_excess(self):
        with self.assertRaises(Reject): self.save(Response(b"x"*1025,**{"Content-Length":"1024"}),1024)
    def test_bad_metadata(self):
        with self.assertRaises(Reject): self.save(Response(b"x"*1024,**{"X-Release-Verification":"verified"}),1024)
    def test_candidate_shape(self):
        self.assertTrue(valid_candidate({"mid":1,"bytes":1024}))
        for row in [{"mid":True,"bytes":1024},{"mid":1,"bytes":20971521},{"mid":0,"bytes":1024},{"mid":1,"bytes":1024,"url":"https://other.invalid"}]:
            self.assertFalse(valid_candidate(row))
    def info(self,app,version):
        pkg,cert=PINS[app]
        return {"packageName":pkg,"certificateSha256":cert,"versionCode":version}
    def test_midan_newer(self):
        self.assertEqual(assess(self.info("midan",17),self.info("midan",14)),"midan")
    def test_recovered_version_floor(self):
        for v in [14,15,16]:
            with self.assertRaises(Reject): assess(self.info("midan",v),self.info("midan",14))
    def test_public_version_floor(self):
        with self.assertRaises(Reject): assess(self.info("midan",18),self.info("midan",19))
    def test_wrong_signer(self):
        with self.assertRaises(Reject): assess(dict(self.info("midan",17),certificateSha256="0"*64),None)
    def test_untrusted_manifest(self):
        with self.assertRaises(Reject): assess(self.info("midan",17),self.info("hasibat",39))
    def test_other_identity(self):
        for app in ("shamna","shamna-qa","dallalna"):
            with self.assertRaises(Reject): assess(self.info(app,100),None)
    def test_hasibat(self):
        self.assertEqual(assess(self.info("hasibat",40),None),"hasibat")
        with self.assertRaises(Reject): assess(self.info("hasibat",39),None)
if __name__=="__main__": unittest.main()
