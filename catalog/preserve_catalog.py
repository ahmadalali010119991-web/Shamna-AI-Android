import json,pathlib,zipfile
root=pathlib.Path(__file__).resolve().parents[1]
a=root/'app/src/main/assets';d=a/'portraits';d.mkdir(exist_ok=True)
prev=root/'previous';r=json.loads((prev/'catalog-report.json').read_text())
demote={'p027-v3','p027-v4','p027-v5','p066-v3','p066-v4'}
with zipfile.ZipFile(prev/'Midan-Studio-v1.5.0-unsigned.apk') as z:
 for e in r['groups']:
  for v in list(e['variants']):
   if v['id'] in demote:
    e['variants'].remove(v);e['legacy'].append(dict(v,reviewReason='لقطات متقاربة من المناسبة نفسها'))
  for v in e['variants']+e['legacy']:
   for suffix in ('.jpg','-thumb.jpg'):
    n=v['id']+suffix;(d/n).write_bytes(z.read('assets/portraits/'+n))
r.update(newPhotos=sum(len(e['variants']) for e in r['groups']),legacy=sum(len(e['legacy']) for e in r['groups']),peopleWithNew=sum(bool(e['variants']) for e in r['groups']),peopleWithFive=sum(len(e['variants'])>=5 for e in r['groups']))
p=a/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(r['groups'],ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
(root/'catalog-report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2))
print({k:r[k] for k in ('newPhotos','legacy','peopleWithNew','peopleWithFive')})
