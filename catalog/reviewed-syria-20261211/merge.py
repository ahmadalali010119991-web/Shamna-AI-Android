"""Append one reviewed portrait and one reviewed historical reference without altering old assets."""
import hashlib,json,pathlib,re,shutil,sys
from PIL import Image,ImageOps
R=pathlib.Path('.')
def load(p): return json.loads(p.read_bytes())
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def save(p,data): p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
def check_asset(folder,ident,v):
 for suffix,k in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')):
  p=folder/(ident+suffix)
  assert sha(p)==v[k],str(p)
  with Image.open(p) as im:
   im.load()
   if suffix=='.jpg':
    assert im.size==(v['width'],v['height']) and min(im.size)>=1080 and max(im.size)>=1920
def dhash(p):
 with Image.open(p) as im:
  a=list(ImageOps.exif_transpose(im).convert('L').resize((9,8)).getdata())
 return sum(1<<i for i in range(64) if a[i+i//8]>a[i+i//8+1])
def source_guard(v):
 assert v['sourceMetadataPassed'] is True and v['editorialCompositionVerified'] is True
 assert v['source'].startswith('https://commons.wikimedia.org/wiki/File:')
 assert v['author'] and v['licenseUrl'].startswith('https://creativecommons.org/licenses/by/')
def append_files(s,out,source_id,final_id):
 for suffix in ('.jpg','-thumb.jpg'):
  dest=out/(final_id+suffix)
  assert not dest.exists(),str(dest)
  shutil.copyfile(s/(source_id+suffix),dest)
def same_source(a,b):
 return any(a.get(ka) and a.get(ka)==b.get(kb) for ka in ('source','originalPage','originalUrl') for kb in ('source','originalPage','originalUrl'))

def main():
 sys.path.insert(0,str(R/'catalog'))
 from check_expansion_preservation import verify
 b=R/'portrait-base'; i=R/'institution-base'; staged=R/'catalog/reviewed-syria-20261211/work'; work=R/'verified-output'
 bp=b/'catalog-report.json'; br=load(bp); irp=i/'institution-catalog.json'; ir=load(irp)
 ledger=load(R/'catalog/institution_review_1816.json')
 assert sha(irp)==ledger['catalogSha256']
 active=[v for g in br['groups'] for v in g['variants']]
 assert len(br['groups'])==148 and len(active)==193
 assert all(v.get('sourceMetadataPassed') is True and v.get('editorialCompositionVerified') is True for v in active)
 assert verify(br,br,b/'portraits')==193
 existing=[v for g in ir for v in g['variants']]
 approvals=set(ledger['approved']); holds=set(ledger['holds'])
 assert len(approvals)==38 and len(existing)==len(approvals|holds) and not approvals&holds
 assert {v['id'] for v in existing}==approvals|holds
 for v in existing:
  for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')):
   assert sha(i/'portraits'/(v['id']+suffix))==v[key]
 p=staged/'portraits'; q=staged/'institutions'
 v,=load(p/'syria-photo-review.json')['staged']; w,=load(q/'institution-review.json')['staged']
 assert v['id']=='p001-fcdo-london-55179874935' and v['personId']=='p001' and v['synthetic'] is False
 assert w['stagingId']=='b019-damascus-tower-bangin-2007' and w['existingInstitutionId']=='b019' and w['historicalOnly'] is True
 source_guard(v);source_guard(w)
 check_asset(p,v['id'],v);check_asset(q,w['stagingId'],w)
 pg,=[g for g in br['groups'] if g['id']=='p001']; ig,=[g for g in ir if g['id']=='b019']
 assert len(pg['variants'])<5
 assert all(v['id']!=old['id'] for g in br['groups'] for old in g['variants']+g['legacy'])
 oldp=list(pg['variants'])+list(pg['legacy'])
 for old in oldp:
  f=b/'portraits'/(old['id']+'.jpg')
  assert not same_source(v,old) and old.get('sha256')!=v['sha256']
  if f.exists(): assert (dhash(f)^dhash(p/(v['id']+'.jpg'))).bit_count()>6,old['id']
 assert all(x['sha256']!=v['sha256'] for x in active)
 new_i='b019-v'+str(max([int(x['id'].rsplit('-v',1)[1]) for x in ig['variants']],default=0)+1)
 assert re.fullmatch(r'b019-v\d{1,3}',new_i)
 for old in ig['variants']:
  assert not same_source(w,old) and old.get('sha256')!=w['sha256']
  assert (dhash(i/'portraits'/(old['id']+'.jpg'))^dhash(q/(w['stagingId']+'.jpg'))).bit_count()>6,old['id']
 pdir=work/'portraits'; idir=work/'institutions'
 shutil.copytree(b/'portraits',pdir/'portraits'); shutil.copytree(i/'portraits',idir/'portraits')
 append_files(p,pdir/'portraits',v['id'],v['id']);append_files(q,idir/'portraits',w['stagingId'],new_i)
 v.update(asset=True,kind='formal',editorialSoloVerified=True,soloExcluded=False,quarantined=False,quality='reviewed',reviewRequired=False,approved=True,status='merged-verified-catalog')
 w.update(id=new_i,asset=True,kind='general',reviewRequired=False,approved=True,status='merged-verified-catalog')
 pg['variants'].append(v);ig['variants'].append(w)
 counts={g['id']:len(g['variants']) for g in br['groups']}; allv=[x for g in br['groups'] for x in g['variants']]
 br.update(coverage=counts,newPhotos=len(allv),peopleWithNew=sum(n>0 for n in counts.values()),peopleWithFive=sum(n==5 for n in counts.values()),sourceCoverage=dict(candidates=len(allv),metadataConfirmed=sum(x.get('sourceMetadataPassed') is True for x in allv),identityConfirmed=sum(x.get('editorialIdentityConfirmed') is True for x in allv)),perPersonReviewCoverage={g['id']:dict(candidates=counts[g['id']],metadataConfirmed=sum(x.get('sourceMetadataPassed') is True for x in g['variants']),missing=5-counts[g['id']]) for g in br['groups']})
 assert verify(load(bp),br,pdir/'portraits')==193
 assert len(allv)==194 and all(n<=5 for n in counts.values())
 save(pdir/'catalog-report.json',br); save(idir/'institution-catalog.json',ir)
 ledger['approved'].append(new_i);ledger['historicalOnly']=list(dict.fromkeys([*ledger['historicalOnly'],new_i]))
 ledger['catalogSha256']=sha(idir/'institution-catalog.json')
 save(idir/'institution-review.json',ledger)
 for old in existing:
  for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')):
   assert sha(idir/'portraits'/(old['id']+suffix))==old[key]
 check_asset(pdir/'portraits',v['id'],v);check_asset(idir/'portraits',new_i,w)
 summary=dict(portraits=194,portraitTarget=740,portraitRemaining=546,portraitPreviousPreserved=193,institutionApproved=len(ledger['approved']),institutionPreviousPreserved=38,portraitId=v['id'],institutionId=new_i,apkBuilt=False)
 save(work/'summary.json',summary);print(json.dumps(summary))
if __name__=='__main__':main()
