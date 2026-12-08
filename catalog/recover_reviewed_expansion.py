import json,pathlib,shutil
from apply_editorial_review import apply_review
from medium_previews import attach_medium_previews
from solo_catalog import rescreen,load_screen,VISUAL_MULTI,VISUAL_UNCERTAIN
root=pathlib.Path(__file__).resolve().parents[1]
a=root/'app/src/main/assets';d=a/'portraits';d.mkdir(exist_ok=True)
prev=root/'previous';r=json.loads((prev/'catalog-report.json').read_text())
assert len(r['groups'])==148 and len({e['id'] for e in r['groups']})==148
r=apply_review(r)
assert r['editorialReview']['quarantined']==12
assert r.get('soloPolicyVersion')==1,'release must use strict solo catalog, never a pre-policy artifact'
r=rescreen(r,prev/'portraits',load_screen())
r['mediumPreviewCount']=attach_medium_previews(r,prev/'portraits',load_screen())
print('Independent medium previews:',r['mediumPreviewCount'],flush=True)
assert r['newPhotos']>0,'empty catalog must not replace a working release'
assert not any(v.get('soloExcluded') or v['id'] in VISUAL_MULTI or v['id'] in VISUAL_UNCERTAIN for e in r['groups'] for v in e['variants'])
assert all(len(e['variants'])<=5 for e in r['groups'])
assert not any(v.get('quarantined') for e in r['groups'] for v in e['variants'])
assert len({v['id'] for e in r['groups'] for v in e['variants']+e['legacy']})==sum(len(e['variants'])+len(e['legacy']) for e in r['groups'])
for e in r['groups']:
 for v in e['variants']+e['legacy']:
  for suf in ('.jpg','-thumb.jpg'):
   n=v['id']+suf;shutil.copyfile(prev/'portraits'/n,d/n)
p=a/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(r['groups'],ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
(root/'catalog-report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2))
print({k:r[k] for k in ('newPhotos','legacy','peopleWithNew','peopleWithFive','editorialReview')})
