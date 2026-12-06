import json,pathlib,shutil,re
root=pathlib.Path(__file__).resolve().parents[1]
src=root/'institution-input';assets=root/'app/src/main/assets'
rows=json.loads((src/'institution-catalog.json').read_text())
for e in rows:
 for v in e['variants']:
  assert re.fullmatch(r'b\d{3,5}-v\d{1,3}',v['id'])
  for suffix in ('.jpg','-thumb.jpg'):
   n=v['id']+suffix;shutil.copyfile(src/'portraits'/n,assets/'portraits'/n)
h=assets/'index.html';s=h.read_text();marker='const institutionalCatalog=[]; /* CI_INSTITUTIONS */'
assert marker in s
h.write_text(s.replace(marker,'const institutionalCatalog='+json.dumps(rows,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_INSTITUTIONS */'))
