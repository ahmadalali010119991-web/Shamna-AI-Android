"""Reproduce the two signed-off review assets from exact public originals."""
from pathlib import Path
import hashlib,json,urllib.request
from PIL import Image,ImageOps
s=Path('catalog/reviewed-syria-20261211')
staged=s/'work'
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
for sub,manifest,key,w,h in [('portraits','portrait-review.json','id',4466,6699),('institutions','institution-review.json','stagingId',2252,3108)]:
 data=json.loads((s/manifest).read_text());v,=data['staged']
 assert v['originalUrl'].startswith('https://upload.wikimedia.org/wikipedia/commons/')
 req=urllib.request.Request(v['originalUrl'],headers={'User-Agent':'MidanStudio-Reviewed-Catalog/1.0 (small, human-reviewed source import)'})
 d=staged/sub;d.mkdir(parents=True,exist_ok=False)
 ident=v[key]; full=d/(ident+'.jpg'); thumb=d/(ident+'-thumb.jpg'); original=d/'original.jpg'
 with urllib.request.urlopen(req,timeout=45) as res:
  assert res.geturl().startswith('https://upload.wikimedia.org/wikipedia/commons/')
  b=res.read(26_000_001)
 assert 0<len(b)<=26_000_000;original.write_bytes(b)
 assert sha(original)==v.get('originalSha256',v['sha256'])
 with Image.open(original) as im:
  im=ImageOps.exif_transpose(im)
  assert im.size==(w,h)
  if sub=='portraits':
   im=im.crop(tuple(v['crop'])); im.save(full,quality=93,optimize=True)
   im.thumbnail((480,700)); im.save(thumb,quality=90,optimize=True)
  else:
   full.write_bytes(b);im.thumbnail((460,640));im.save(thumb,quality=89)
  assert Image.open(full).size==(v['width'],v['height'])
 original.unlink()
 v['sha256']=sha(full);v['thumbSha256']=sha(thumb)
 dest='syria-photo-review.json' if sub=='portraits' else 'institution-review.json'
 (d/dest).write_text(json.dumps(data,ensure_ascii=False,indent=2))
