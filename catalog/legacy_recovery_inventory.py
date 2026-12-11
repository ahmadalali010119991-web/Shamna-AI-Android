"""Recover unreviewed native-resolution candidates from the existing archive.
No downloads, no promotion, no synthetic imagery. Explicitly rejected bytes
stay quarantined. The source and full-frame editorial audit remains required.
"""
import json,pathlib,hashlib,collections,urllib.parse
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen,SOURCE_EXCLUDED,VISUAL_MULTI,VISUAL_UNCERTAIN
root=pathlib.Path('.');base=root/'previous';photos=base/'portraits';out=root/'legacy-review';out.mkdir(exist_ok=True)
data=json.loads((base/'catalog-report.json').read_text())
screen=load_screen();blocked=set(SOURCE_EXCLUDED)|set(VISUAL_MULTI)|set(VISUAL_UNCERTAIN)
def key(s):
 return urllib.parse.unquote(urllib.parse.urlsplit(str(s or '')).path).replace('_',' ').casefold()
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def dhash(im):
 a=list(im.convert('L').resize((9,8)).getdata())
 return sum((1<<i) for i in range(64) if a[(i//8)*9+i%8]>a[(i//8)*9+i%8+1])
counts=collections.Counter();candidates=[]
# Compare with all active portraits, not just the people selected for recovery.
active_source={key(v.get('source')) for g in data['groups'] for v in g['variants']}
active_sha={sha(photos/(v['id']+'.jpg')) for g in data['groups'] for v in g['variants']}
prior_rejected={(d.get('id'),key(d.get('source'))) for d in data.get('rejectionLedger',[])}
for g in sorted(data['groups'],key=lambda g:(len(g['variants']),g['id'])):
 if len(g['variants'])>=5:continue
 existing=[]
 for v in g['variants']:
  with Image.open(photos/(v['id']+'.jpg')) as im:existing.append(dhash(im))
 for v in g['legacy']:
  counts['legacy examined']+=1
  ident=v['id'];src=key(v.get('source'))
  if ident in blocked or v.get('quarantined') or v.get('soloExcluded') or v.get('synthetic') or v.get('reviewReason') or 'hold' in str(v.get('sourceReview','')).lower() or (g['id'],src) in prior_rejected:
   counts['prior rejection preserved']+=1;continue
  if not src.startswith('/wiki/file:') or src in active_source:
   counts['source already used or invalid']+=1;continue
  try:
   p=photos/(ident+'.jpg')
   with Image.open(p) as im:
    im=ImageOps.exif_transpose(im).convert('RGB')
    if min(im.size)<1080 or max(im.size)<1920:counts['native resolution insufficient']+=1;continue
    if sha(p) in active_sha:counts['duplicate']+=1;continue
    sig=dhash(im)
    if any((sig^prev).bit_count()<=6 for prev in existing):counts['near duplicate']+=1;continue
    reason=screen(im,v.get('kind','general'))
    if reason:counts[reason]+=1;continue
    candidates.append(dict(personId=g['id'],id=ident,source=v.get('source'),license=v.get('license'),width=im.width,height=im.height,sha256=sha(p),thumbSha256=sha(photos/(ident+'-thumb.jpg')),reviewRequired=True))
    existing.append(sig);active_source.add(src);active_sha.add(sha(p))
  except Exception:counts['unreadable or incomplete']+=1
# Export only originals that passed the unchanged screen, never approve.
import shutil
for c in candidates:
 for suf in ('.jpg','-thumb.jpg'):
  name=c['id']+suf;shutil.copyfile(photos/name,out/name)
for pos in range(0,len(candidates),4):
 board=Image.new('RGB',(1440,2000),'white');draw=ImageDraw.Draw(board)
 for i,c in enumerate(candidates[pos:pos+4]):
  x,y=i%2*720,i//2*1000
  with Image.open(out/(c['id']+'.jpg')) as im:t=ImageOps.contain(im.convert('RGB'),(700,940))
  board.paste(t,(x+(720-t.width)//2,y+5));draw.text((x+10,y+950),c['id'],fill='black')
 board.save(out/('full-frame-%02d.jpg'%(pos//4+1)),quality=92)
report=dict(counts=dict(counts),candidateCount=len(candidates),approved=0,candidates=candidates)
(out/'index.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print('Legacy recovery candidates:',len(candidates),'approved: 0',dict(counts),flush=True)
