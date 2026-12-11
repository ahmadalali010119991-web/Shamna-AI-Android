from pathlib import Path
import hashlib,json,shutil,sys,urllib.request
from PIL import Image,ImageOps
ROOT=Path('.')
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def get(p): return json.loads(p.read_text())
def put(p,obj): p.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
def verifyfiles(assets,rows):
 for row in rows:
  for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')):
   assert sha(assets/(row['id']+suffix))==row[key],row['id']+suffix
def dhash(p):
 with Image.open(p) as im:
  a=list(ImageOps.exif_transpose(im).convert('L').resize((9,8)).getdata())
 return sum(1<<i for i in range(64) if a[i+i//8]>a[i+i//8+1])
def same(a,b):
 return bool({a.get(k) for k in ('source','originalPage','originalUrl')}&{b.get(k) for k in ('source','originalPage','originalUrl')}-{None,''}) or a['sha256']==b.get('sha256')
batch=ROOT/'catalog/reviewed-batch-03'
def prepare():
 files=ROOT/'verified-input';files.mkdir()
 rows=get(batch/'reviewed.json')
 assert len(rows)==3 and {x['personId'] for x in rows}=={'p080','p141','institution'}
 for v in rows:
  dest=files/(v['id']+'.jpg')
  url=v['originalUrl']; assert url.startswith('https://upload.wikimedia.org/wikipedia/commons/')
  req=urllib.request.Request(url,headers={'User-Agent':'MidanStudio-Reviewed-Catalog/1.0 (three reviewed Wikimedia files)'})
  with urllib.request.urlopen(req,timeout=40) as r:
   assert r.geturl().startswith('https://upload.wikimedia.org/wikipedia/commons/')
   b=r.read(12_000_001)
  assert 0<len(b)<=12_000_000
  dest.write_bytes(b)
  assert sha(dest)==v['originalSha256']==v['sha256']
  assert v['sourceMetadataPassed'] and v['editorialCompositionVerified'] and not v['synthetic']
  thumb=files/(v['id']+'-thumb.jpg')
  with Image.open(dest) as im:
   assert im.size==(v['width'],v['height']) and min(im.size)>=1080 and max(im.size)>=1920
   t=ImageOps.exif_transpose(im); t.thumbnail((480,650)); t.save(thumb,quality=89,optimize=True)
  v['thumbSha256']=sha(thumb)
 put(files/'reviewed.json',rows)
def merge():
 sys.path.insert(0,str(ROOT/'catalog'))
 from check_expansion_preservation import verify
 bp=ROOT/'portrait-base';bi=ROOT/'institution-base';o=ROOT/'verified-output'
 report=get(bp/'catalog-report.json'); inst=get(bi/'institution-catalog.json'); ledger=get(bi/'institution-review.json')
 active=[x for group in report['groups'] for x in group['variants']]
 old_inst=[x for group in inst for x in group['variants']]
 old_approved=set(ledger['approved']); old_held=set(ledger['holds'])
 assert len(report['groups'])==148 and len(active)==194 and len(old_approved)==39
 assert verify(report,report,bp/'portraits')==194 and sha(bi/'institution-catalog.json')==ledger['catalogSha256']
 assert len(old_inst)==len(old_approved|old_held) and {x['id'] for x in old_inst}==old_approved|old_held and not old_approved&old_held
 verifyfiles(bi/'portraits',old_inst)
 for d,name in ((bp,'portraits'),(bi,'institutions')): shutil.copytree(d/'portraits',o/name/'portraits')
 def copy(v,new_id,collection):
  src=ROOT/'verified-input'; dst=o/collection/'portraits'
  for suffix in ('.jpg','-thumb.jpg'):
   d=dst/(new_id+suffix); assert not d.exists();shutil.copyfile(src/(v['id']+suffix),d)
  v['id']=new_id; v['asset']=True; verifyfiles(dst,[v])
 for v in get(ROOT/'verified-input/reviewed.json'):
  if v['personId']=='institution':
   assert all(not same(v,x) for x in old_inst)
   sig=dhash(ROOT/'verified-input'/(v['id']+'.jpg'))
   assert all((sig^dhash(bi/'portraits'/(x['id']+'.jpg'))).bit_count()>5 for x in old_inst)
   assert not any('جسر دير الزور المعلق' in x['name'] for x in inst)
   next_b='b'+str(max(int(x['id'][1:]) for x in inst)+1).zfill(3)
   new_id=next_b+'-v1'
   copy(v,new_id,'institutions');v['kind']='general';v['historicalOnly']=True
   inst.append(dict(id=next_b,name='جسر دير الزور المعلق (تاريخي)',country='سورية',category='place',aliases='الجسر المعلق الفرات دير الزور',historicalOnly=True,variants=[v],legacy=[]))
   ledger['approved'].append(new_id);ledger['historicalOnly'].append(new_id)
  else:
   group,=[g for g in report['groups'] if g['id']==v['personId']]
   assert not group['variants'],v['personId']
   assert all(not same(v,x) for x in [*active,*group['legacy']])
   sig=dhash(ROOT/'verified-input'/(v['id']+'.jpg'))
   for old in group['legacy']:
    p=bp/'portraits'/(old['id']+'.jpg')
    if p.exists(): assert (sig^dhash(p)).bit_count()>6,old['id']
   copy(v,v['id'],'portraits')
   v.update(kind='formal',quality='reviewed',soloExcluded=False,quarantined=False)
   group['variants'].append(v)
 newactive=[x for g in report['groups'] for x in g['variants']]
 counts={g['id']:len(g['variants']) for g in report['groups']}
 assert len(newactive)==196 and all(n<=5 for n in counts.values()) and len(ledger['approved'])==40
 report.update(coverage=counts,newPhotos=len(newactive),peopleWithNew=sum(n>0 for n in counts.values()),peopleWithFive=sum(n==5 for n in counts.values()),sourceCoverage=dict(candidates=len(newactive),metadataConfirmed=sum(x.get('sourceMetadataPassed') is True for x in newactive),identityConfirmed=sum(x.get('editorialIdentityConfirmed') is True for x in newactive)),perPersonReviewCoverage={g['id']:dict(candidates=counts[g['id']],metadataConfirmed=sum(x.get('sourceMetadataPassed') is True for x in g['variants']),missing=5-counts[g['id']]) for g in report['groups']})
 assert verify(get(bp/'catalog-report.json'),report,o/'portraits'/'portraits')==194
 verifyfiles(o/'institutions'/'portraits',old_inst)
 put(o/'portraits/catalog-report.json',report); put(o/'institutions/institution-catalog.json',inst)
 ledger['catalogSha256']=sha(o/'institutions/institution-catalog.json')
 put(o/'institutions/institution-review.json',ledger)
 result=dict(portraits=196,portraitTarget=740,portraitRemaining=544,portraitPreviousPreserved=194,newPortraits=['p080-steinmeier-bonn-20240525','p141-embassy-ramaphosa-20220613'],institutionApproved=40,institutionPreviousPreserved=39,newInstitution=new_id,apkBuilt=False)
 put(o/'summary.json',result);print(result)
if __name__=='__main__': {'prepare':prepare,'merge':merge}[sys.argv[1]]()
