"""Recover native crops via documented parent/derivative links, not facial recognition.
Matching compares the same photograph's pixels, never biometric identity.
Output is a review pool, not automatic publication.
"""
import hashlib,io,json,pathlib,re,time,urllib.parse,urllib.request,urllib.error
import cv2,numpy as np
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen
from reacquire_archive_originals import helpers
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'linked-crop-recovery';OUT.mkdir(exist_ok=True)
PAIRS=[
 ('p001','Ahmed al-Sharaa in April 2025.jpg','Ilham Aliyev met with Ahmed al-Sharaa, April 2025.jpg'),
 ('p001','Ahmed al-Sharaa.jpg','Andrii Sybiha and Ahmed al-Sharaa 2.jpg'),
 ('p003','Murhaf Abu Qasra (2026-01-28) (cropped).jpg','Vladimir Putin and Ahmed al-Sharaa (2026-01-28).jpg'),
 ('p004','Anas Khattab.jpg','أنس حسان خطاب.jpg'),
]
agent='MidanStudio/linked-original-crops (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
def get(url,limit=30_000_000):
 u=urllib.parse.urlsplit(url)
 if u.scheme!='https' or u.hostname not in ('commons.wikimedia.org','upload.wikimedia.org') or u.username or u.password:raise ValueError('unsafe source')
 time.sleep(1.2)
 with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':agent}),timeout=20) as r:
  data=r.read(limit+1)
 if len(data)>limit:raise ValueError('response too large')
 return data
def api(**kw):
 return json.loads(get('https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(format='json',**kw)),8_000_000))
def normalize(s):
 return re.sub(r'\s+',' ',str(s).replace('_',' ')).strip().casefold()
def original(info):
 raw=get(info['url'])
 with Image.open(io.BytesIO(raw)) as im:
  if im.width*im.height>60_000_000:raise ValueError('pixel count')
  pic=ImageOps.exif_transpose(im).convert('RGB')
 return pic,hashlib.sha256(raw).hexdigest()
def locate_same_photo(parent,derivative):
 # Match the same photograph, at several plausible source-pixel scales.
 # Limit working size, then convert the matched region to native coordinates.
 factor=min(1.,1400/max(parent.size))
 scene=cv2.cvtColor(np.asarray(parent.resize((round(parent.width*factor),round(parent.height*factor)))),cv2.COLOR_RGB2GRAY)
 template=cv2.cvtColor(np.asarray(derivative),cv2.COLOR_RGB2GRAY)
 best=None
 for scale in (.75,1.,1.25,1.5,2.,2.5,3.,4.):
  w,h=round(derivative.width*factor*scale),round(derivative.height*factor*scale)
  if min(w,h)<32 or w>=scene.shape[1] or h>=scene.shape[0]:continue
  t=cv2.resize(template,(w,h),interpolation=cv2.INTER_AREA)
  if float(t.std())<8:continue
  m=cv2.matchTemplate(scene,t,cv2.TM_CCOEFF_NORMED)
  _,score,_,(x,y)=cv2.minMaxLoc(m)
  # Exclude nearby matching positions when checking a genuinely separate match.
  m[max(0,y-h//2):y+h//2+1,max(0,x-w//2):x+w//2+1]=-1
  second=float(cv2.minMaxLoc(m)[1])
  if score>=.92 and score-second>=.08 and (best is None or score>best[0]):
   best=(score,round(x/factor),round(y/factor),round(w/factor),round(h/factor))
 if best is None:raise ValueError('same-photograph pixel link not confirmed')
 return best
def candidate_crop(parent,match,screen):
 score,x,y,w,h=match
 # Crop at native resolution only, including the complete matched reference.
 for cw,ch in ((1080,1920),(1280,1920),(1440,1920),(1440,2160),(1620,2160)):
  if cw>parent.width or ch>parent.height or w>cw or h>ch:continue
  for off in (.15,.25,.35):
   left=round(max(0,min(parent.width-cw,x+(w-cw)/2)))
   top=round(max(0,min(parent.height-ch,y-h*off)))
   if not (left<=x and top<=y and left+cw>=x+w and top+ch>=y+h):continue
   box=(left,top,left+cw,top+ch);crop=parent.crop(box)
   if not screen(crop,'formal'):return crop,box
 raise ValueError('no native high-resolution crop passed solo framing')
def main():
 h=helpers();val=h['val'];screen=load_screen();records=[]
 titles=list(dict.fromkeys(t for _,a,b in PAIRS[:1] for t in (a,b)))
 q=api(action='query',titles='|'.join('File:'+t for t in titles),prop='imageinfo',iiprop='url|size|extmetadata',redirects=1)['query']
 pages={normalize(p['title']):p for p in q['pages'].values()}
 for n,(gid,ref,parent_name) in enumerate(PAIRS,1):
  if n!=1:continue
  row=dict(personId=gid,referenceTitle=ref,parentTitle=parent_name,source='https://commons.wikimedia.org/wiki/File:'+urllib.parse.quote(parent_name.replace(' ','_')),referenceSource='https://commons.wikimedia.org/wiki/File:'+urllib.parse.quote(ref.replace(' ','_')),reviewRequired=True,editorialIdentityConfirmed=False,galleryApproved=False)
  records.append(row)
  try:
   rp=pages[normalize('File:'+ref)];pp=pages[normalize('File:'+parent_name)]
   ri=rp['imageinfo'][0];pi=pp['imageinfo'][0]
   row['parentSize']=[pi['width'],pi['height']]
   if min(pi['width'],pi['height'])<1080 or max(pi['width'],pi['height'])<1920:raise ValueError('parent native resolution too low')
   # Confirm the reference page actually links to the exact documented original.
   links=api(action='query',pageids=rp['pageid'],prop='links',plnamespace=6,pllimit=100)['query']['pages'][str(rp['pageid'])].get('links',[])
   if normalize(pp['title']) not in {normalize(x['title']) for x in links}:raise ValueError('documented parent link not confirmed')
   pm=pi['extmetadata'];rm=ri['extmetadata'];lic=val(pm,'LicenseShortName')
   author=val(pm,'Attribution') or val(pm,'Artist')
   if lic!=val(rm,'LicenseShortName') or not (lic in ('Public domain','CC0 1.0') or (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) and author and val(pm,'LicenseUrl'))):raise ValueError('compatible modification rights not confirmed')
   restrictions=val(pm,'Restrictions')
   if any(t.strip().casefold() not in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',restrictions)):raise ValueError('additional source restrictions')
   row.update(license=lic,author=author,licenseUrl=val(pm,'LicenseUrl'),sourceDescription=val(pm,'ImageDescription'),referenceDescription=val(rm,'ImageDescription'))
   orig,oh=original(pi);reference,rh=original(ri)
   match=locate_same_photo(orig,reference)
   if n==1:
    # Explicit upper-body recrop from editorial inspection of the original comparison.
    # Retain the documented matched head region and exclude the lower handshake.
    score,x,y,w,h=match
    options=[(533,t,1613,t+1920) for t in (220,320,420)]
    selected=None
    for b in options:
     if not (b[0]<=x and b[1]<=y and b[2]>=x+w and b[3]>=y+h):continue
     if not (0<=b[0]<b[2]<=orig.width and 0<=b[1]<b[3]<=orig.height):continue
     c=orig.crop(b)
     if not screen(c,'formal'):selected=(c,b);break
    if selected is None:raise ValueError('upper recrop cannot retain linked reference at native resolution')
    crop,box=selected
   else:crop,box=candidate_crop(orig,match,screen)
   ident=gid+'-linked-original-'+str(n)
   crop.save(OUT/(ident+'.jpg'),quality=94)
   thumb=ImageOps.contain(crop,(320,320));thumb.save(OUT/(ident+'-thumb.jpg'),quality=90)
   board=Image.new('RGB',(960,440),'white');draw=ImageDraw.Draw(board)
   for i,im in enumerate((orig,reference,crop)):
    t=ImageOps.contain(im,(304,400));board.paste(t,(i*320+(320-t.width)//2,0))
   draw.text((8,410),ident+' original / documented crop / proposed native crop',fill='black')
   board.save(OUT/(ident+'-comparison.jpg'),quality=91)
   row.update(id=ident,originalSha256=oh,referenceSha256=rh,matchScore=round(match[0],5),crop=list(box),width=crop.width,height=crop.height,derivative=True,synthetic=False,sha256=hashlib.sha256((OUT/(ident+'.jpg')).read_bytes()).hexdigest(),status='pending visual editorial review')
  except urllib.error.HTTPError as ex:
   row['status']='HTTP '+str(ex.code)
   if ex.code==429:break
  except Exception as ex:row['status']=str(ex)[:180]
  print(gid,ref,row.get('status'),flush=True)
 (OUT/'linked-crop-report.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
 print('Native linked crop candidates:',sum('id' in r for r in records),'of',len(PAIRS),flush=True)
if __name__=='__main__':main()
