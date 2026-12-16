"""Independent whole-photograph duplicate audit of three editorially reviewed candidates.
No facial identity matching. No production modification; preserve baseline.
"""
import hashlib, json, pathlib, re, time, urllib.parse
import cv2,numpy as np
from PIL import Image,ImageOps

ROOT=pathlib.Path('.')
OUT=ROOT/'portrait-supplement-audit';OUT.mkdir(exist_ok=True)
cv2.setNumThreads(1)
ORB=cv2.ORB_create(nfeatures=1000)
BF=cv2.BFMatcher(cv2.NORM_HAMMING)
CANDIDATES=[
('p041','17018144456','e3f00b75357fc78aa25f37922365ee4c6662f1e2856f6386a517d6e59ef42446','https://commons.wikimedia.org/wiki/File:Mostafa_Madbouly_(2023).jpg','CC BY 4.0','2023-10-25'),
('p014','17020273495','a43644dc3189c78c3a156fa59c8e16b35a1315790898021f04616f0fda728f63','https://commons.wikimedia.org/wiki/File:Mohammed_Bin_Salman_al-Saud2.jpg','CC BY-SA 3.0','2014'),
('p107','17020273495','e6a4e6a62be84a546eb30487426b83a5f874c7be6feaf43206942c3f719a50d2','https://commons.wikimedia.org/wiki/File:Jonas_Gahr_St%C3%B8re_-_25061469895.jpg','CC BY 2.0','2016-02-16'),
]
def load(p):return json.loads(p.read_text())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def features(p):
    with Image.open(p) as im:
        im.draft('RGB',(800,800));im=ImageOps.exif_transpose(im).convert('L')
        tiny=np.array(im.resize((9,8),Image.Resampling.LANCZOS))
        dh=sum(int(v)<<i for i,v in enumerate((tiny[:,1:]>tiny[:,:-1]).ravel()))
        im.thumbnail((800,800),Image.Resampling.LANCZOS);a=np.array(im)
    k,d=ORB.detectAndCompute(a,None)
    return dh,np.float32([q.pt for q in k]),d,a.shape
def match(a,b):
    if a[2] is None or b[2] is None or len(a[2])<2 or len(b[2])<2:return 0,0.,0.
    pairs=BF.knnMatch(a[2],b[2],k=2)
    good=[p[0] for p in pairs if len(p)==2 and p[0].distance<.72*p[1].distance]
    if len(good)<12:return 0,0.,0.
    aa=np.float32([a[1][m.queryIdx] for m in good]);bb=np.float32([b[1][m.trainIdx] for m in good])
    _,mask=cv2.findHomography(aa,bb,cv2.RANSAC,3.)
    if mask is None:return 0,0.,0.
    ok=mask.ravel().astype(bool)
    if ok.sum()<3:return int(ok.sum()),float(ok.mean()),0.
    def cov(x,shape):return cv2.contourArea(cv2.convexHull(x[ok]))/max(1,shape[0]*shape[1])
    return int(ok.sum()),float(ok.mean()),max(cov(aa,a[3]),cov(bb,b[3]))
def main():
    start=time.monotonic()
    report=load(ROOT/'previous/catalog-report.json')
    coverage=load(ROOT/'portrait-coverage/coverage.json')
    ids={p['id'] for g in coverage for p in g['photos']}
    assert len(coverage)==148 and len(ids)==193
    baseline=ROOT/'previous/portraits'
    paths=sorted(p for p in baseline.glob('*.jpg') if not p.name.endswith('-thumb.jpg'))
    assert ids.issubset({p.stem for p in paths})
    assert len(paths)>=193
    checks=[]
    for pid,aid,digest,source,license,date in CANDIDATES:
        base=ROOT/('supplement-'+aid)
        records=[r for r in load(base/'downloaded-pending-review.json') if r['sha256']==digest]
        assert len(records)==1
        r=records[0]
        assert r['id']==pid and r['source_page']==source and r['license']==license and r.get('author') and r.get('license_url')
        assert re.fullmatch(r'quarantine/[A-Za-z0-9-]+\.jpg',r['file'])
        p=base/r['file'];assert sha(p)==digest
        with Image.open(p) as im:
            assert im.format=='JPEG' and im.size==(r['width'],r['height'])
            assert min(im.size)>=1080 and max(im.size)>=1920
        checks.append((r,p,features(p),[]))
    for p in paths:
        f=features(p);digest=sha(p)
        for r,_,c,hits in checks:
            dh=(f[0]^c[0]).bit_count()
            n,ratio,spread=match(f,c)
            if digest==r['sha256'] or dh<=6 or (n>=25 and ratio>=.65 and spread>=.12):
                hits.append(dict(baseline_id=p.stem,active=p.stem in ids,exact=digest==r['sha256'],dhash_distance=dh,inliers=n,inlier_ratio=round(ratio,3),spread=round(spread,3)))
    results=[]
    for r,p,c,hits in checks:
        # Distinguish an inactive copy from an active duplicate; all matches remain held for review.
        decision='distinctness_pass' if not hits else 'hold_possible_duplicate'
        results.append(dict(id=r['id'],sha256=r['sha256'],source=r['source_page'],decision=decision,matches=hits,baseline_files=len(paths),baseline_active=len(ids),production_approved=False,source_record=r))
        if not hits:
            (OUT/p.name).write_bytes(p.read_bytes())
    summary=dict(baseline_active=193,baseline_originals_compared=len(paths),candidates=3,distinctness_pass=sum(x['decision']=='distinctness_pass' for x in results),holds=sum(x['decision']!='distinctness_pass' for x in results),production_approved=0,elapsed_seconds=round(time.monotonic()-start,1),results=results)
    (OUT/'audit.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
    print(json.dumps({k:v for k,v in summary.items() if k!='results'}),flush=True)
    for x in results:print(x['id'],x['decision'],x['matches'],flush=True)
if __name__=='__main__':main()
