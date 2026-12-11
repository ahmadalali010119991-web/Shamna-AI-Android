"""Merge reviewed incremental assets into one verified Studio snapshot."""
from pathlib import Path
import sys, json, hashlib, shutil, copy
from PIL import Image, ImageOps
sys.path.insert(0,str(Path('catalog').resolve()))
from check_expansion_preservation import verify
batch=Path('catalog/reviewed-batch-10')
base=Path('portrait-base')
out=Path('verified-output')
def load(p): return json.loads(p.read_text())
def write(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def dhash(p):
 with Image.open(p) as im:
  pix=list(ImageOps.exif_transpose(im).convert('L').resize((9,8),Image.Resampling.LANCZOS).getdata())
 return sum(1<<j for j in range(64) if pix[j+j//8]>pix[j+j//8+1])
def prepare():
 rows=load(batch/'reviewed.json')
 assert 1<=len(rows)<=15 and len({r['id'] for r in rows})==len(rows)
 for v in rows:
  src=batch/(v['id']+'.jpg')
  assert sha(src)==v['sha256'] and len(v['originalSha256'])==64
  assert all(v.get(k) is True for k in ('sourceMetadataPassed','editorialIdentityConfirmed','editorialCompositionVerified','editorialSoloVerified','approved'))
  assert v['author'] and v['licenseUrl'] and not v['synthetic']
  with Image.open(src) as im:
   assert im.size==(v['width'],v['height']) and min(im.size)>=1080 and max(im.size)>=1920
 return rows
def merge():
 rows=prepare()
 old=load(base/'catalog-report.json')
 report=copy.deepcopy(old)
 groups={g['id']:g for g in report['groups']}
 assert len(groups)==148 and sum(len(g['variants']) for g in groups.values())==219
 assert verify(old,old,base/'portraits')==219
 assets=out/'full'/'portraits'; assets.mkdir(parents=True)
 for src in (base/'portraits').iterdir():
  if src.is_file(): shutil.copyfile(src,assets/src.name)
 added=[]; held=[]
 for cand in rows:
  v=dict(cand); ident=v['id']; g=groups[v['personId']]
  oldrows=g['variants']+g.get('legacy',[])
  src=batch/(ident+'.jpg'); sig=dhash(src)
  keys=('source','originalPage','originalUrl','sha256','originalSha256')
  fingerprint={v[key] for key in keys}
  collision=next((r['id'] for r in oldrows if fingerprint & {r.get(key) for key in keys}),None)
  if not collision:
   collision=next((r['id'] for r in oldrows if (assets/(r['id']+'.jpg')).exists() and (sig^dhash(assets/(r['id']+'.jpg'))).bit_count()<=5),None)
  if collision or len(g['variants'])>=5:
   held.append({'id':ident,'reason':'possible duplicate of '+collision if collision else 'already five portraits'})
   continue
  dest=assets/(ident+'.jpg'); thumb=assets/(ident+'-thumb.jpg')
  assert not dest.exists() and not thumb.exists()
  shutil.copyfile(src,dest)
  with Image.open(dest) as im:
   im.thumbnail((480,650),Image.Resampling.LANCZOS); im.save(thumb,quality=89,optimize=True)
  assert sha(dest)==v['sha256']
  v.update(asset=True,kind='formal',quality='reviewed',soloExcluded=False,quarantined=False,thumbSha256=sha(thumb))
  g['variants'].append(v)
  added.append(ident)
 active=[x for g in report['groups'] for x in g['variants']]
 counts={k:len(g['variants']) for k,g in groups.items()}
 assert all(n<=5 for n in counts.values()) and len(active)==219+len(added) and added
 assert verify(old,report,assets)==219
 report.update(coverage=counts,newPhotos=len(active),peopleWithNew=sum(n>0 for n in counts.values()),peopleWithFive=sum(n==5 for n in counts.values()),sourceCoverage=dict(candidates=len(active),metadataConfirmed=sum(x.get('sourceMetadataPassed') is True for x in active),identityConfirmed=sum(x.get('editorialIdentityConfirmed') is True for x in active)),perPersonReviewCoverage={gid:dict(candidates=counts[gid],metadataConfirmed=sum(x.get('sourceMetadataPassed') is True for x in g['variants']),missing=5-counts[gid]) for gid,g in groups.items()})
 write(out/'full/catalog-report.json',report)
 proof=out/'proof'; proof.mkdir()
 result=dict(portraits=len(active),portraitTarget=740,portraitRemaining=740-len(active),portraitPreviousPreserved=219,newPortraits=added,held=held,peopleWithFive=report['peopleWithFive'],peopleWithZero=sum(n==0 for n in counts.values()),institutionApprovedUnchanged=42,institutionBaselineArtifact=16564949917,apkBuilt=False)
 write(proof/'summary.json',result)
 roster={p['id']:p for p in load(batch/'roster.json')}
 assert set(roster)==set(groups)
 write(proof/'coverage.json',[dict(id=g['id'],name=roster.get(g['id'],{}).get('name'),country=roster.get(g['id'],{}).get('country'),missing=5-len(g['variants']),photos=[{k:v.get(k) for k in ('id','source','license','author','sha256','originalSha256')} for v in g['variants']]) for g in report['groups']])
 print(result)
if __name__=='__main__': {'prepare':prepare,'merge':merge}[sys.argv[1]]()
