"""Propose crops of explicitly caption-positioned subjects from original photos.
Use source caption positions, never facial recognition or identity inference.
Only exactly two detected frontal regions are considered; visual review remains mandatory.
"""
import collections,hashlib,io,json,os,pathlib,re,time,urllib.parse,urllib.request,urllib.error
import cv2,numpy as np
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen
from reacquire_archive_originals import helpers
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'position-crop-review';OUT.mkdir(exist_ok=True)
# Reviewed archived captions explicitly place the named subject on this side.
TARGETS={
'p033-v3':('right','Joseph Aoun'),'p079-v2':('left','Friedrich Merz'),
'p082-v3':('right','Boris Pistorius'),'p096-v4':('right','Antonio Tajani'),
'p096-v5':('right','Antonio Tajani'),'p102-v3':('left','Bart De Wever'),
'p102-v4':('left','Bart De Wever'),'p102-v5':('right','Bart De Wever'),
'p110-v3':('right','Petteri Orpo'),'p113-v1':('right','Kyriakos Mitsotakis'),
'p135-v3':('left','Penny Wong'),'p141-v3':('left','Cyril Ramaphosa'),
'p141-v2':('right','Cyril Ramaphosa'),'p145-v5':('right','Ursula von der Leyen'),
'p145-v7':('right','Ursula von der Leyen'),'p147-v5':('left','Kaja Kallas'),
'p147-v6':('left','Kaja Kallas')}
# Additional explicit two-person source captions in the verified 182-photo baseline.
TARGETS.update({'p006-v1':('right','Hind Kabawat'),
'p038-v3':('left','Mohammad Mustafa'),
'p082-v4':('left','Boris Pistorius'),
'p102-v8':('right','Bart De Wever'),
'p112-v7':('left','Donald Tusk')})
if os.environ.get('MIDAN_CAPTION_TARGET_IDS'):
    selected=set(os.environ['MIDAN_CAPTION_TARGET_IDS'].split(','))
    assert selected<=TARGETS.keys(), 'Unknown caption target ID'
    TARGETS={k:v for k,v in TARGETS.items() if k in selected}
AGENT='MidanStudio/explicit-caption-crop-review (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
def get(url,limit=35_000_000):
 u=urllib.parse.urlsplit(url)
 if u.scheme!='https' or u.hostname not in ('commons.wikimedia.org','upload.wikimedia.org') or u.username or u.password:raise ValueError('unsafe source')
 time.sleep(1.0)
 with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':AGENT}),timeout=25) as r:
  data=r.read(limit+1)
  if len(data)>limit:raise ValueError('response exceeds byte cap')
 return data
def api(**kw):
 return json.loads(get('https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(format='json',**kw)),8_000_000))
def propose(im,side,detector,screen):
 w,h=im.size
 scale=min(1.,1600/max(w,h))
 gray=np.asarray(im.convert('L').resize((round(w*scale),round(h*scale))))
 detected=detector.detectMultiScale(gray,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(detected)!=2:raise ValueError('not exactly two frontal regions')
 a,b=sorted(([float(v)/scale for v in f] for f in detected),key=lambda f:f[0]+f[2]/2)
 target,other=(a,b) if side=='left' else (b,a)
 x,y,fw,fh=target;ox,oy,ow,oh=other
 if abs(x+fw/2-ox-ow/2)<max(fw,ow)*1.5:raise ValueError('subjects overlap too closely')
 # Crop entirely outside the other face, with extra safety margin. An
 # editorial comparison must still reject any hands, body or background people.
 for ch in (1920,2160,2400):
  if ch>h:continue
  for cw in (round(ch*9/16),round(ch*2/3),round(ch*3/4)):
   if cw<1080 or cw>w:continue
   for top_fraction in (.08,.14,.22,.30):
    left=round(max(0,min(w-cw,x+fw/2-cw/2)))
    top=round(max(0,min(h-ch,y-ch*top_fraction)))
    box=(left,top,left+cw,top+ch)
    if not(left<=x and top<=y and left+cw>=x+fw and top+ch>=y+fh):continue
    if side=='left' and box[2]>ox-ow*.35:continue
    if side=='right' and box[0]<ox+ow*1.35:continue
    crop=im.crop(box)
    if not screen(crop,'formal'):return crop,box
 raise ValueError('no native isolated framing')
def main():
 d=json.loads((ROOT/'previous/catalog-report.json').read_text())
 h=helpers();val=h['val'];norm=h['norm'];screen=load_screen()
 detector=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
 rows=[];stats=collections.Counter()
 for g in d['groups']:
  for v in g['variants']+g['legacy']:
   if v['id'] not in TARGETS or v.get('quarantined'):continue
   if len(g['variants'])>=5:continue
   side,name=TARGETS[v['id']]
   caption=v.get('description','')
   if not caption or name.casefold() not in caption.casefold():continue
   if v.get('source') in {x.get('source') for x in g['variants']}:continue
   source=v['source'];u=urllib.parse.urlsplit(source)
   if u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:'):continue
   title=urllib.parse.unquote(u.path[len('/wiki/'):])
   rows.append((g,v,side,name,title))
 records=[]
 # Batches of 10 bound the metadata request size.
 for off in range(0,len(rows),10):
  part=rows[off:off+10]
  try:
   q=api(action='query',titles='|'.join(t for _,_,_,_,t in part),prop='imageinfo',iiprop='url|size|extmetadata',redirects=1)['query']
  except Exception as ex:
   print('metadata lookup error',str(ex)[:180],flush=True);break
  pages={norm(p['title']):p for p in q['pages'].values()}
  for g,v,side,name,title in part:
   ident=v['id']+'-caption-crop'
   row=dict(id=ident,originalId=v['id'],personId=g['id'],source=v['source'],captionPosition=side,sourceName=name,referenceDescription=v['description'],editorialIdentityConfirmed=False,galleryApproved=False,reviewRequired=True)
   records.append(row)
   try:
    info=pages[norm(title)]['imageinfo'][0];m=info['extmetadata']
    if norm(val(m,'ImageDescription'))!=norm(v['description']):raise ValueError('live positional caption differs from reviewed caption')
    lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist')
    if lic!=v['license'] or not (lic in ('Public domain','CC0 1.0') or (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) and author and val(m,'LicenseUrl'))):raise ValueError('modification rights not confirmed')
    if any(t.strip().casefold() not in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',val(m,'Restrictions'))):raise ValueError('additional source restrictions')
    if min(info['width'],info['height'])<1080 or max(info['width'],info['height'])<1920:raise ValueError('original resolution too low')
    raw=get(info['url'])
    with Image.open(io.BytesIO(raw)) as src:
     if src.width*src.height>80_000_000:raise ValueError('pixel count')
     im=ImageOps.exif_transpose(src).convert('RGB')
    crop,box=propose(im,side,detector,screen)
    full=OUT/(ident+'.jpg');thumb=OUT/(ident+'-thumb.jpg')
    crop.save(full,quality=94);ImageOps.contain(crop,(320,320)).save(thumb,quality=90)
    board=Image.new('RGB',(960,440),'white');draw=ImageDraw.Draw(board)
    for i,img in enumerate((im,crop)):
     t=ImageOps.contain(img,(460,400));board.paste(t,(i*480+(480-t.width)//2,0))
    draw.text((8,414),ident+' / source position: '+side+' / original and candidate',fill='black')
    board.save(OUT/(ident+'-comparison.jpg'),quality=92)
    row.update(status='pending visual editorial review',license=lic,author=author,licenseUrl=val(m,'LicenseUrl'),crop=list(box),width=crop.width,height=crop.height,originalSha256=hashlib.sha256(raw).hexdigest(),sha256=hashlib.sha256(full.read_bytes()).hexdigest(),thumbSha256=hashlib.sha256(thumb.read_bytes()).hexdigest(),derivative=True,synthetic=False)
    stats['proposed']+=1
   except urllib.error.HTTPError as ex:
    row['status']='HTTP '+str(ex.code);stats[row['status']]+=1
    if ex.code==429:
     (OUT/'position-crop-report.json').write_text(json.dumps(records,ensure_ascii=False,indent=2));return
   except Exception as ex:
    row['status']=str(ex)[:180];stats[row['status']]+=1
   print(ident,row['status'],flush=True)
 (OUT/'position-crop-report.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
 print('Explicit caption recovery:',len(rows),'eligible,',dict(stats),flush=True)
if __name__=='__main__':main()
