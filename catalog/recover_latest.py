import json,pathlib,zipfile
root=pathlib.Path(__file__).resolve().parents[1]
a=root/'app/src/main/assets';d=a/'portraits';d.mkdir(exist_ok=True)
prev=root/'previous';r=json.loads((prev/'catalog-report.json').read_text())
apk=next((x for x in [prev/'Midan-Studio-v1.6.1-unsigned.apk',prev/'Midan-Studio-v1.6.2-unsigned.apk',prev/'Midan-Studio-v1.6.0-unsigned.apk'] if x.exists()),None)
assert apk and apk.name=='Midan-Studio-v1.6.1-unsigned.apk', 'expanded catalog required'
assert sum(len(e['variants']) for e in r['groups'])>=61, 'expanded catalog incomplete'
with zipfile.ZipFile(apk) as z:
 for e in r['groups']:
  for v in e['variants']+e['legacy']:
   for suffix in ('.jpg','-thumb.jpg'):
    n=v['id']+suffix;(d/n).write_bytes(z.read('assets/portraits/'+n))
r['recoveredFrom']=apk.name
p=a/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(r['groups'],ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
(root/'catalog-report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2))
print({k:r.get(k) for k in ('newPhotos','legacy','peopleWithNew','recoveredFrom')})
