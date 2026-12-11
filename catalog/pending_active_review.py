"""Incremental full-frame/source audit of unapproved active portraits only.
Do not modify the acquisition checkpoint or approve any photograph here.
"""
import json,pathlib,hashlib,shutil,subprocess,sys
from PIL import Image,ImageOps,ImageDraw
base=pathlib.Path('previous');out=pathlib.Path('pending-review');out.mkdir(exist_ok=True)
catalog=json.loads((base/'catalog-report.json').read_text())
active=[(g,v) for g in catalog['groups'] for v in g['variants']]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def already(g,v):
 if v.get('sourceMetadataPassed') is not True or v.get('editorialCompositionVerified') is not True:return False
 return all(v.get(k) and sha(base/'portraits'/(v['id']+s))==v[k] for s,k in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')))
pending={v['id'] for g,v in active if not already(g,v)}
assert len({v['id'] for g,v in active})==len(active)
for g in catalog['groups']:
 g['variants']=[v for v in g['variants'] if v['id'] in pending];g['legacy']=[]
catalog['newPhotos']=len(pending)
(out/'candidate-report.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2))
subprocess.run([sys.executable,'catalog/audit_editorial.py','--catalog',str(out/'candidate-report.json'),'--photos',str(base/'portraits'),'--out',str(out)],check=True)
audits={a['photoId']:a for a in json.loads((out/'audit.json').read_text())['records']}
records=[]
for g,v in active:
 ident=v['id']
 if ident not in pending:continue
 a=audits[ident]
 assert a['personId']==g['id'] and a['source']==v['source']
 for s in ('.jpg','-thumb.jpg'):
  p=base/'portraits'/(ident+s);dest=out/p.name
  with Image.open(p) as im:im.load()
  shutil.copyfile(p,dest)
 records.append(dict(id=ident,personId=g['id'],name=g.get('name'),source=v['source'],license=v['license'],width=v['width'],height=v['height'],sha256=sha(out/(ident+'.jpg')),thumbSha256=sha(out/(ident+'-thumb.jpg')),sourceMetadataPassed=a['sourceStatus'] in ('name-in-source-metadata','sole-structured-subject-confirmed') and not a['problems'],sourceAudit=a,editorialCompositionVerified=False))
for pos in range(0,len(records),4):
 board=Image.new('RGB',(1440,2000),'white');draw=ImageDraw.Draw(board)
 for i,r in enumerate(records[pos:pos+4]):
  x,y=i%2*720,i//2*1000
  with Image.open(out/(r['id']+'.jpg')) as im:t=ImageOps.contain(im.convert('RGB'),(700,940))
  board.paste(t,(x+(720-t.width)//2,y+5));draw.text((x+10,y+950),r['id']+' | '+str(r['width'])+' x '+str(r['height']),fill='black')
 board.save(out/('full-frame-%02d.jpg'%(pos//4+1)),quality=92)
summary=dict(active=len(active),previouslyApproved=len(active)-len(pending),pending=len(pending),sourcePasses=sum(r['sourceMetadataPassed'] for r in records),automaticApprovals=0,records=records)
(out/'review-index.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
print({k:v for k,v in summary.items() if k!='records'},flush=True)
