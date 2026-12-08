"""Editorial multi-photo catalog. Preserve previous pictures only as explicitly labelled legacy; no fake upscaling or identity recognition."""
import json, pathlib, urllib.request, urllib.parse, urllib.error, time, io, re, html, zipfile, hashlib, collections
from PIL import Image,ImageOps
import cv2,numpy as np
import shutil
from depicts_evidence import exact_depiction,depicts_ids
started=time.monotonic(); deadline=started+1500
root=pathlib.Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets';out=assets/'portraits';out.mkdir(exist_ok=True)
seed=json.loads((root/'catalog/seed.json').read_text())
prev=root/'previous';old=json.loads((prev/'catalog-report.json').read_text())
byid={e['id']:e for e in seed};groups={e['id']:{'id':e['id'],'variants':[],'legacy':[]} for e in seed}
agent='MidanStudio/structured-catalog (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
limited=False;requests=0;download_count=0;max_downloads=300
stats=collections.Counter();details=[];hashes=set()
# Preserve existing bytes and move repeated-event pictures to the optional review section.
demote={'p027-v3','p027-v4','p027-v5','p066-v3','p066-v4'}
# Restore the latest completed expansion artifact directly, rather than an older APK.
for group in old['groups']:
 for k in ('variants','legacy'):
  for v in group[k]:
   ident=v['id']
   for suffix in ('.jpg','-thumb.jpg'):
    n=ident+suffix;shutil.copyfile(prev/'portraits'/n,out/n)
   groups[group['id']][k].append(v)
   stats['preserved '+k]+=1
assert len(groups)==len(seed) and sum(len(g['variants'])+len(g['legacy']) for g in groups.values())>=141,'previous catalog missing'
from apply_editorial_review import apply_review
reviewed=apply_review(dict(groups=list(groups.values())))
assert reviewed['editorialReview']['quarantined']==12
print('Reviewed baseline',reviewed['newPhotos'],reviewed['editorialReview'],flush=True)
# Persist only definitive content/quality failures. Transient errors are retryable.
quality_failures={'resolution','tight framing','no reliable face framing','crowd','multiple people','subject too distant','blur','soft face','post-resize resolution','near duplicate','same event','duplicate','cross-person source conflict'}
prior_details=old.get('details',[])
attempted={(d['id'],d['source']) for d in prior_details if d.get('reason') in quality_failures and d.get('id') and d.get('source')}
attempted.update((d['id'],d['source']) for d in old.get('rejectionLedger',[]) if d.get('reason') in quality_failures and d.get('id') and d.get('source'))
for gid,group in groups.items():
 for v in group['variants']+group['legacy']:
  if v.get('source'):attempted.add((gid,v['source']))
initial_attempts=len(attempted)
# Only accepted files and definitive failures survive across batches.
durable_attempts=set(attempted)
# Only record searches whose returned candidate list was fully consumed.
search_ledger={tuple(x) for x in old.get('structuredSearchLedger',[]) if isinstance(x,list) and len(x)==2 and isinstance(x[0],str) and type(x[1]) is int and 0<=x[1]<8}
initial_searches=len(search_ledger)
def get(host,path,maxsize=8_000_000):
 global limited,requests
 if limited:raise ValueError('rate limit cooldown')
 if time.monotonic()>deadline:raise ValueError('batch time budget')
 time.sleep(1.0);requests+=1
 url='https://'+host+path
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':agent}),timeout=16) as r:
   b=r.read(maxsize+1)
   if len(b)>maxsize:raise ValueError('size')
   return b
 except urllib.error.HTTPError as ex:
  if ex.code==429:limited=True;print('HTTP 429: stopping; Retry-After',ex.headers.get('Retry-After'),flush=True)
  raise
def api(host,**params):
 return json.loads(get(host,'/w/api.php?'+urllib.parse.urlencode(dict(params,format='json'))))
def norm(x):return re.sub(r'\s+',' ',x.replace('_',' ')).strip().casefold()
def val(m,k):return re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]*>',' ',str(m.get(k,{}).get('value',''))))).strip()
def safeurl(s,host):
 if not isinstance(s,str):return ''
 u=urllib.parse.urlsplit(s)
 if u.hostname!=host or u.username or u.password or u.port not in (None,443) or u.scheme not in ('','http','https'):return ''
 return urllib.parse.urlunsplit(('https',host,u.path,u.query,''))
def classify(s):
 s=s.casefold().replace('_',' ').replace('-',' ')
 if re.search(r'portrait|official photo|headshot|head shot',s):return 'formal'
 if re.search(r'press conference|press briefing|speaks|speech|statement|address(?:es)?|microphone|podium',s):return 'statement'
 if re.search(r'meets|meeting|talks|bilateral|summit|delegation',s):return 'meeting'
 if re.search(r'visit|tour|arrival|walk|inspection',s):return 'field'
 return 'general'
def metadata(page,allow_source_crop=False):
 if not re.search(r'\.(jpe?g|png|webp)$',page.get('title',''),re.I):return None
 title=page.get('title','').replace('_',' ').replace('-',' ')
 if re.search(r'\b(poster|reward|map|flag|signature|logo|stamp|coin|caricature|quotes?|mural|painting|drawing|engraving|etching|estampe|gravure|lithograph|lithographie|woodcut|manuscript|manuscrit|screens?|exhibition|waxwork|sculpture|statue|screenshot|collage)\b',title,re.I):return None
 source_crop=bool(re.search(r'\b(?:crop(?:ped)?\d*|detail)\b',title,re.I))
 if source_crop and not allow_source_crop:return None
 i=(page.get('imageinfo') or [{}])[0];m=i.get('extmetadata',{})
 lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist');licurl=val(m,'LicenseUrl');restr=val(m,'Restrictions')
 src=safeurl(i.get('descriptionurl',''),'commons.wikimedia.org')
 if not src and page.get('title','').startswith('File:'):src='https://commons.wikimedia.org/wiki/'+urllib.parse.quote(page['title'].replace(' ','_'),safe=':')
 if any(t.strip().casefold() not in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',restr)):return None
 public=bool(re.fullmatch(r'CC0(?: 1.0)?|Public domain',lic,re.I))
 if not(public or re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) or lic in {'Attribution','GODL-India','OGL 3','OGL-om 1.0','European Parliament'}):return None
 if lic=='Attribution' and not licurl:licurl=src
 if not public and not(author and licurl):return None
 urls=list(dict.fromkeys(u for u in (safeurl(i.get('thumburl'),'upload.wikimedia.org'),safeurl(i.get('url'),'upload.wikimedia.org')) if u))
 if not urls or not src:return None
 if min(i.get('width',0),i.get('height',0))<1080 or max(i.get('width',0),i.get('height',0))<1920:return None
 return dict(urls=urls,author=author,license=lic,licenseUrl=licurl,source=src,restrictions=restr,kind='formal' if source_crop else classify(page.get('title','')),pageid=page.get('pageid'),date=val(m,'DateTimeOriginal') or val(m,'DateTime'),description=val(m,'ImageDescription')[:1000],sourceCrop=source_crop)
face=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
profile=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_profileface.xml')
def distinct_profile(a,front):
 # Profile checks can catch bystanders not detected by the frontal model.
 h,w=a.shape
 x,y,fw,fh=front
 for flip in (False,True):
  scan=cv2.flip(a,1) if flip else a
  for px,py,pw,ph in profile.detectMultiScale(scan,scaleFactor=1.1,minNeighbors=5,minSize=(30,30)):
   if flip:px=w-px-pw
   ix=max(0,min(x+fw,px+pw)-max(x,px));iy=max(0,min(y+fh,py+ph)-max(y,py))
   if ix*iy < .35*min(fw*fh,pw*ph):return True
 return False
def quality(im,kind='general',min_short=1080,min_long=1920):
 w,h=im.size
 if min(w,h)<min_short or max(w,h)<min_long:return 'resolution'
 a=np.array(im.convert('L').resize((max(1,round(w*1000/max(w,h))),max(1,round(h*1000/max(w,h))))))
 ah,aw=a.shape
 if cv2.Laplacian(a,cv2.CV_64F).var()<45:return 'blur'
 faces=face.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(faces)==0:return 'no reliable face framing'
 if len(faces)!=1:return 'multiple people'
 if distinct_profile(a,faces[0]):return 'multiple people'
 if max(f[3] for f in faces)<ah*.105:return 'subject too distant'
 for x,y,fw,fh in faces:
  # A formal headshot may occupy more of the frame; never accept clipped faces.
  if kind=='f