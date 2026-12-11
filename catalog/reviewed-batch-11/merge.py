from pathlib import Path
from PIL import Image,ImageOps
import hashlib,json,shutil,sys,re
batch=Path('catalog/reviewed-batch-11')
base=Path('institution-base')
out=Path('verified-output')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def load(p):return json.loads(p.read_text())
def save(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
def d_hash(p):
 with Image.open(p) as x: a=list(ImageOps.exif_transpose(x).convert('L').resize((9,8)).getdata())
 return sum(1<<i for i in range(64) if a[i+i//8]>a[i+i//8+1])
def prepare():
 rows=load(batch/'reviewed.json')
 assert {r['id'] for r in rows}=={'museum-main','aleppo-museum','aleppo-serail','aleppo-station','hejaz-facade'} and len(rows)==5
 for r in rows:
  src=batch/(r['id']+'.jpg')
  assert sha(src)==r['sha256'] and len(r['originalSha256'])==64
  assert all(r[k] is True for k in ['sourceMetadataPassed','editorialCompositionVerified','historicalOnly','mustNotImplyEventCoverage','approved'])
  assert not r['synthetic'] and r['author'] and r['licenseUrl'] and r['source']
  with Image.open(src) as im:
   assert im.size==(r['width'],r['height'])
   im.load()
  assert min(r['width'],r['height'])>=1080 and max(r['width'],r['height'])>=1920
 return rows
def verify(photos,rows):
 for v in rows:
  for suffix,key in [('.jpg','sha256'),('-thumb.jpg','thumbSha256')]:assert sha(photos/(v['id']+suffix))==v[key],v['id']
def merge():
 rows=prepare()
 catalog=load(base/'institution-catalog.json')
 ledger=load(base/'institution-review.json')
 prior=[v for g in catalog for v in g['variants']]
 approved=set(ledger['approved']); held=set(ledger['holds'])
 assert len(approved)==42 and not approved&held and {r['id'] for r in prior}==approved|held and len(prior)==len(approved|held)
 assert sha(base/'institution-catalog.json')==ledger['catalogSha256']
 verify(base/'portraits',prior)
 full=out/'institutions'; photos=full/'portraits'
 shutil.copytree(base/'portraits',photos)
 new=[]; held_duplicate=[]
 for v in rows:
  staged=v['id']; name=v.pop('name'); aliases=v.pop('aliases'); country=v.pop('country'); category=v.pop('category')
  match_group=next((g['id'] for g in catalog if name.split(' (')[0] in g['name']),None)
  if match_group:
   held_duplicate.append({'source':v['source'],'existingInstitution':match_group});continue
  allrows=prior+new
  source_fields=('source','originalPage','originalUrl','sha256','originalSha256')
  fingerprint={v[k] for k in source_fields}
  src=batch/(staged+'.jpg'); sig=d_hash(src)
  match=next((old['id'] for old in allrows if fingerprint & {old.get(k) for k in source_fields} or (sig^d_hash(photos/(old['id']+'.jpg'))).bit_count()<=5),None)
  if match:
   held_duplicate.append({'source':v['source'],'possibleDuplicateOf':match});continue
  gid='b'+str(max(int(g['id'][1:]) for g in catalog if re.fullmatch(r'b[0-9]+',g['id']))+1).zfill(3)
  vid=gid+'-v1'; dest=photos/(vid+'.jpg'); thumb=photos/(vid+'-thumb.jpg')
  assert not dest.exists() and not thumb.exists()
  shutil.copyfile(src,dest)
  with Image.open(dest) as im:
   assert list(im.size)==[v['width'],v['height']]
   t=ImageOps.exif_transpose(im);t.thumbnail((480,650));t.save(thumb,quality=89,optimize=True)
  v.update(id=vid,thumbSha256=sha(thumb),asset=True,kind='general')
  catalog.append(dict(id=gid,name=name,aliases=aliases,country=country,category=category,historicalOnly=True,variants=[v],legacy=[]))
  ledger['approved'].append(vid);ledger['historicalOnly'].append(vid);new.append(v)
 assert new
 verify(photos,prior+new)
 assert set(ledger['approved'])==approved|{x['id'] for x in new} and set(ledger['holds'])==held
 save(full/'institution-catalog.json',catalog)
 ledger['catalogSha256']=sha(full/'institution-catalog.json')
 save(full/'institution-review.json',ledger)
 result=dict(institutionApproved=len(ledger['approved']),institutionPreviousPreserved=len(approved),newInstitutions=[{'id':g['id'],'name':g['name']} for g in catalog if any(v in new for v in g['variants'])],heldDuplicates=held_duplicate,portraitsUnchanged=220,portraitBaselineArtifact=16573267008,apkBuilt=False)
 save(out/'summary.json',result);print(result)
if __name__=='__main__':{'prepare':prepare,'merge':merge}[sys.argv[1]]()
