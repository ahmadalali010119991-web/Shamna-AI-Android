"""Editorial multi-photo catalog. Preserve previous pictures only as explicitly labelled legacy; no fake upscaling or identity recognition."""
import json, pathlib, urllib.request, urllib.parse, urllib.error, time, io, re, html, zipfile, hashlib, collections
from PIL import Image,ImageOps
import cv2,numpy as np
import shutil, os
from depicts_evidence import exact_depiction,depicts_ids
from structured_objects import resolve_objects,single_named_subject
object_cache={}
started=time.monotonic(); deadline=started+min(3000,max(60,int(os.environ.get('MIDAN_BATCH_SECONDS','1500'))))
root=pathlib.Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets';out=assets/'portraits';out.mkdir(exist_ok=True)
seed=json.loads((root/'catalog/seed.json').read_text())
prev=root/'previous';old=json.loads((prev/'catalog-report.json').read_text())
byid={e['id']:e for e in seed};groups={e['id']:{'id':e['id'],'variants':[],'legacy':[]} for e in seed}
agent='MidanStudio/structured-catalog (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
limited=False;requests=0;download_count=0;max_downloads=min(600,max(1,int(os.environ.get('MIDAN_MAX_DOWNLOADS','300'))))
target_new=max(1,int(os.environ.get('MIDAN_TARGET_NEW','740')))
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
search_ledger={tuple(x) for x in old.get('structuredSearchLedger',[]) if isinstance(x,list) and len(x)==2 and isinstance(x[0],str) and type(x[1]) is int and 0<=x[1]<24}
initial_searches=len(search_ledger)
from source_backoff import fetch_json, SourceCooldown
def get(host,path,maxsize=8_000_000,*,api_request=False):
 global limited,requests
 if limited:raise ValueError('rate limit cooldown')
 if time.monotonic()>deadline:raise ValueError('batch time budget')
 time.sleep(1.0);requests+=1
 url='https://'+host+path
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':agent}),timeout=16) as r:
   b=r.read(maxsize+1)
   if len(b)>maxsize:raise ValueError('size')
   return (b,r.headers) if api_request else b
 except urllib.error.HTTPError as ex:
  if ex.code==429 and not api_request:limited=True;print('HTTP 429: stopping; Retry-After',ex.headers.get('Retry-After'),flush=True)
  raise
def api(host,**params):
 global limited
 path='/w/api.php?'+urllib.parse.urlencode(dict(params,format='json',maxlag=5))
 try:return fetch_json(lambda:get(host,path,api_request=True),deadline=deadline)
 except SourceCooldown as ex:
  limited=True
  print('Source cooldown:',str(ex),flush=True)
  raise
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
  if kind=='formal':
   if fh>ah*.62 or fw>aw*.66 or y<ah*.018 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.91:return 'tight framing'
  elif fh>ah*.34 or fw>aw*.40 or y<ah*.045 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.72:return 'tight framing'
  crop=a[y:y+fh,x:x+fw]
  if cv2.Laplacian(crop,cv2.CV_64F).var()<35:return 'soft face'
 return ''
from solo_catalog import rescreen
solo_baseline=rescreen(reviewed,out,quality)
print('Strict solo baseline',solo_baseline['newPhotos'],solo_baseline['soloAudit']['reasons'],flush=True)
target_new=min(target_new,sum(max(0,5-len(g['variants'])) for g in groups.values()))
# A changed acceptance rule invalidates the previously completed phase ledger.
if old.get('soloPolicyVersion')!=1 or old.get('portraitSearchVersion')!=6:search_ledger.clear()
def save(im,path,size,q):
 im=im.copy();im.thumbnail((size,size),Image.Resampling.LANCZOS);im.save(path,'JPEG',quality=q,optimize=True)
def event_key(source):
 t=urllib.parse.unquote(source).split('File:')[-1].casefold()
 ec=re.search(r'p[-_ ]?(\d{6})[-_ ]\d{2}[-_ ]\d{2}',t)
 if ec:return 'ec-event-'+ec.group(1)
 t=re.sub(r'\.(jpg|jpeg|png|webp)$','',t)
 t=re.sub(r'[_ -]*\(?crop(?:ped)?\d*\)?$','',t)
 t=re.sub(r'[_ ]*\([0-9]{1,14}\)$','',t)
 t=re.sub(r'[_ ]+\d{1,14}$','',t)
 return re.sub(r'\s+',' ',t.replace('_',' ')).strip()
def dhash(im):
 a=np.asarray(im.convert('L').resize((9,8)),dtype=np.int16)
 return sum(int(v)<<i for i,v in enumerate((a[:,1:]>a[:,:-1]).flatten()))
def source_key(url):
 return norm(urllib.parse.unquote(urllib.parse.urlsplit(url).path).removeprefix('/wiki/File:'))
def source_conflict(person_id,source):
 key=source_key(source)
 return any(source_key(v.get('source',''))==key for gid,g in groups.items() if gid!=person_id for v in g['variants'] if v.get('source'))
def matching_photograph(a,b):
 # Match whole-frame image features only to detect re-encodings/crops of
 # the same photograph. Never use facial embeddings or identify a person.
 def features(im):
  w,h=im.size;ratio=min(1,800/max(w,h))
  gray=np.array(im.convert('L').resize((max(1,round(w*ratio)),max(1,round(h*ratio)))))
  pts,des=cv2.ORB_create(nfeatures=1000).detectAndCompute(gray,None)
  return pts,des,gray.shape
 ka,da,sa=features(a);kb,db,sb=features(b)
 if da is None or db is None:return False
 pairs=cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da,db,k=2)
 good=[p[0] for p in pairs if len(p)==2 and p[0].distance<.72*p[1].distance]
 if len(good)<40:return False
 aa=np.float32([ka[m.queryIdx].pt for m in good]);bb=np.float32([kb[m.trainIdx].pt for m in good])
 matrix,mask=cv2.findHomography(aa,bb,cv2.RANSAC,3.0)
 if matrix is None or mask is None:return False
 ok=mask.ravel().astype(bool)
 if ok.sum()<40 or ok.mean()<.78:return False
 def coverage(pts,shape):
  return cv2.contourArea(cv2.convexHull(pts))/max(1,shape[0]*shape[1])
 return min(coverage(aa[ok],sa),coverage(bb[ok],sb))>=.25
def add(e,m):
 global download_count
 if limited or time.monotonic()>deadline or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 group=groups[e['id']]
 marker=(e['id'],m['source'])
 if marker in attempted:return
 attempted.add(marker)
 if source_conflict(e['id'],m['source']):
  stats['cross-person source conflict']+=1;details.append({'id':e['id'],'source':m['source'],'reason':'cross-person source conflict'});return
 if not m.get('distinctFrameRetry') and any(event_key(v['source'])==event_key(m['source']) or same_caption_event(v,m) for v in group['variants']):stats['same event']+=1;details.append({'id':e['id'],'source':m['source'],'reason':'same event'});return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im,m['kind'])
   if reason:
    if reason=='resolution' and url!=m['urls'][-1]:continue
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;details.append({'id':e['id'],'source':m['source'],'reason':'duplicate'});return
   sig=dhash(im)
   for v in group['variants']:
    with Image.open(out/(v['id']+'.jpg')) as previm:
     if (sig^dhash(previm)).bit_count()<=6 or (m.get('distinctFrameRetry') and matching_photograph(im,previm)):stats['near duplicate']+=1;details.append({'id':e['id'],'source':m['source'],'reason':'near duplicate'});return
   if min(im.size)*min(1,3200/max(im.size))<1080:stats['post-resize resolution']+=1;details.append({'id':e['id'],'source':m['source'],'reason':'post-resize resolution'});return
   hashes.add(digest)
   n=1
   while (out/(e['id']+'-v'+str(n)+'.jpg')).exists():n+=1
   ident=e['id']+'-v'+str(n)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened',reviewRequired=True,soloScreen='single-frontal-no-separate-profile',editorialSoloVerified=False)
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return


# Prioritize zero-coverage people and new contexts; rotate across people,
# preserving accepted files. Search in English and the actual Arabic name.
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
def ranked():
 # Spread coverage across missing people first; Syria remains highest priority.
 return sorted(seed,key=lambda e:(len(groups[e['id']]['variants']),0 if e['country']=='سورية' else 1,priority.index(e['country']) if e['country'] in priority else len(priority),e['id']))
def stop():return limited or time.monotonic()>deadline or download_count>=max_downloads or stats['new']>=target_new
def getpages(**args):
 return list(api('commons.wikimedia.org',action='query',prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1,**args).get('query',{}).get('pages',{}).values())
def normalized_name(s):
 return norm(re.sub(r'[-‐‑–—]+',' ',s))
def caption_risk(title,desc):
 s=norm(title+' '+desc)
 if re.search(r'\btalking to\b',norm(title)):return True
 # Only explicit descriptions of a group composition in the filename are
 # screened out here; normal meeting portraits remain eligible for inspection.
 filename=norm(title).replace('-',' ')
 if re.search(r'\b(group (?:photo(?:graph)?|portrait|picture)|family photo|shak(?:e|es|ing) hands|handshake|raising hands together|photo de groupe|gruppenfoto|foto de grupo|foto coletiva|gruppfoto|estatua|escultura|scultura|busto)\b',filename):return True
 if re.search(r'(صورة جماعية|مصافحة|تمثال|مجسم شمعي)',filename):return True
 if re.search(r'\b(phone call|telephone call|telephonic|on the phone|via phone|speaking by telephone|speaking by phone|phone conversation|telephone conversation|videoconference|video conference|virtually|earlier in the day|quote by|quotation by|quote from|quotes by|wax figure|on screens|garden of lights)\b',s):return True
 if re.search(r'(مكالمة هاتفية|اتصال هاتفي|عبر الهاتف|عن بعد|اقتباس من|لوحة فنية)',s):return True
 return False
def event_caption(v):
 d=norm(v.get('description',''))
 # identical long official captions are evidence of the same event, even with serial-prefixed filenames.
 d=re.sub(r'\b\d{1,2}:\d{2}:\d{2}\b','',d)
 return d if len(d)>60 else ''
def same_caption_event(a,b):
 x,y=event_caption(a),event_caption(b)
 return bool(x and y and x==y)
def eligible_caption(page,archive=False):
 i=(page.get('imageinfo') or [{}])[0]
 m=i.get('extmetadata',{})
 if caption_risk(page.get('title',''),val(m,'ImageDescription')):return False
 # Historical artworks may carry a modern digitization date. Reject explicit
 # nonphotographic media named in the filename independently.
 title=norm(page.get('title',''))
 if re.search(r'\b(engraving|etching|estampe|gravure|lithograph(?:ie)?|woodcut|manuscript|manuscrit|duc de lorraine|duke of lorraine)\b',title):return False
 original_date=val(m,'DateTimeOriginal')
 if archive:
  # Dated documentary archive, never a modern scan of a historic artwork.
  # Only an explicitly recorded capture date is eligible; not an upload date.
  year=re.search(r'\b(201[0-9])\b',original_date)
  return bool(year)
 date=original_date or val(m,'DateTime')
 year=re.search(r'\b(1[4-9]\d{2}|20\d{2})\b',date)
 return not year or int(year.group(1))>=2020
def structured_candidates(e,phase):
 qid=person_qids.get(e['id'])
 if not qid or stop():return []
 query='haswbstatement:P180='+qid+' filetype:bitmap'
 # Discover distinctly named portrait files rather than repeatedly downloading group events.
 terms=['intitle:portrait','intitle:headshot','intitle:official','intitle:crop','intitle:speech']
 archive=phase>=12
 if archive:
  # Known older photographs are dated explicitly in the gallery. These
  # phases require the sole canonical structured subject, not name matches.
  terms_archive=['intitle:portrait','intitle:headshot','intitle:official','intitle:speech']
  query+=' '+terms_archive[phase-12];page_offset=0
 elif phase<5:
  query+=' '+terms[phase];page_offset=0
 else:
  # Search new pages of structured, canonical-person results without depending
  # on English portrait keywords; all source and solo gates still apply.
  page_offset=(phase-8)*40
 result=getpages(generator='search',gsrnamespace=6,gsrsearch=query,gsrlimit=40,gsroffset=page_offset)
 possible=[]
 for page in result:
  m=metadata(page,allow_source_crop=True)
  if m and (eligible_caption(page,archive=True) if archive else eligible_caption(page)) and (e['id'],m['source']) not in attempted and isinstance(page.get('pageid'),int):
   possible.append((page,m))
 found=[]
 # Search results are only discovery. Re-read exact MediaInfo P180 statements.
 for offset in range(0,len(possible),15):
  if stop():break
  batch=possible[offset:offset+15]
  ids=['M'+str(page['pageid']) for page,_ in batch]
  result=api('commons.wikimedia.org',action='wbgetentities',ids='|'.join(ids),props='claims').get('entities',{})
  for (page,m),mid in zip(batch,ids):
   if exact_depiction(result.get(mid,{}),qid):
    m['singleStructuredSubject']=depicts_ids(result.get(mid,{}))=={qid}
    if (archive or m.get('sourceCrop')) and not m['singleStructuredSubject']:continue
    if archive:m.update(archivalSource=True,archiveCaptureDate=m['date'])
    m.update(sourceEvidence='commons-depicts-statement',sourceName=e['name'],sourceQid=qid,sourceMediaInfo=mid,reviewRequired=True)
    found.append(m)
 return found
def evidence_for(page,names):
 i=(page.get('imageinfo') or [{}])[0]
 title=normalized_name(page.get('title',''))
 rawdesc=val(i.get('extmetadata',{}),'ImageDescription');desc=normalized_name(rawdesc)
 if not eligible_caption(page):return None
 date=val(i.get('extmetadata',{}),'DateTimeOriginal') or val(i.get('extmetadata',{}),'DateTime')
 year=re.search(r'\b(18\d{2}|19\d{2}|20\d{2})\b',date)
 if year and int(year.group(1))<2020:return None
 for n in names:
  if len(n.strip())<5:continue
  key=normalized_name(n);pat=r'(?<!\w)'+re.escape(key)+r'(?!\w)'
  dm=re.search(pat,desc);tm=re.search(pat,title)
  # Reject a different same-name person explicitly distinguished by a suffix.
  if re.search(pat+r'[, ._-]+(?:jr\.?|junior)\b',desc+' '+title,re.I):continue
  # A name mentioned only late in a caption can be a person discussed, not depicted.
  if dm:
   before=desc[max(0,dm.start()-100):dm.start()]
   if re.search(r'\b(about|regarding|following (?:a |his |her )?meeting with|on behalf of|in memory of|quote from)\s*[^.]{0,80}$',before):continue
   if tm:return ('source-title-and-description',n)
   if dm.start()<120 and not re.search(r'\b(?:delivers remarks|addresses the media|speaks to the press|speaks at|holds a press conference)\b',before):return ('source-leading-description',n)
  elif tm and not desc:return ('source-title',n)
 return None
def lookup_categories():
 # Resolve canonical English Wikipedia pages in batches, then exact Commons
 # category properties. A category is a discovery source, not identity proof.
 mapped={};cat={};labels={};human_qids={}
 for gid,v in old.get('canonicalPeople',{}).items():
  if gid in byid and isinstance(v,dict) and v.get('title')==byid[gid]['title'] and re.fullmatch(r'Q[1-9]\d*',str(v.get('qid',''))):
   human_qids[gid]=v['qid'];cat[gid]=v.get('category','');labels[gid]=v.get('labels',[])
 unresolved=[e for e in seed if e['id'] not in human_qids]
 for offset in range(0,len(unresolved),20):
  if stop():break
  batch=unresolved[offset:offset+20]
  try:
   data=api('en.wikipedia.org',action='query',titles='|'.join(e['title'] for e in batch),prop='pageprops',ppprop='wikibase_item',redirects=1)['query']
   by={normalized_name(x['title']):x for x in data.get('pages',{}).values()}
   alias={normalized_name(x['from']):normalized_name(x['to']) for x in data.get('normalized',[])+data.get('redirects',[])}
   for e in batch:
    key=normalized_name(e['title'])
    for _ in range(8):
     if key not in alias or alias[key]==key:break
     key=alias[key]
    q=by.get(key,{}).get('pageprops',{}).get('wikibase_item','')
    if re.fullmatch(r'Q\d+',q):mapped[e['id']]=q
  except Exception as ex:print('Canonical title lookup',str(ex)[:140],flush=True)
 rev={q:gid for gid,q in mapped.items()}
 qs=list(rev)
 for off in range(0,len(qs),20):
  if stop():break
  try:
   result=api('www.wikidata.org',action='wbgetentities',ids='|'.join(qs[off:off+20]),props='claims|labels',languages='en|ar').get('entities',{})
   for q,e in result.items():
    gid=rev.get(q)
    if not gid:continue
    claims=e.get('claims',{})
    def vals(k):return [x.get('mainsnak',{}).get('datavalue',{}).get('value') for x in claims.get(k,[]) if x.get('rank')!='deprecated']
    if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
    human_qids[gid]=q
    cats=[x for x in vals('P373') if isinstance(x,str) and x]
    if cats:cat[gid]=cats[0].removeprefix('Category:')
    labels[gid]=[x.get('value','') for x in e.get('labels',{}).values()]
  except Exception as ex:print('Commons category lookup',str(ex)[:140],flush=True)
 return cat,labels,human_qids
categories,canonical_labels,person_qids=lookup_categories()
def primary_portraits():
 # Retrieve exact P18 filenames from already validated human QIDs in small batches.
 # P18 supplies textual source attribution, not proof of the isolated subject's identity.
 targets=[e for e in ranked() if person_qids.get(e['id']) and len(groups[e['id']]['variants'])<5]
 for off in range(0,len(targets),20):
  if stop():break
  batch=targets[off:off+20]
  try:
   entities=api('www.wikidata.org',action='wbgetentities',ids='|'.join(person_qids[e['id']] for e in batch),props='claims').get('entities',{})
  except Exception as ex:
   print('P18 batch lookup',str(ex)[:140],flush=True);continue
  rows=[]
  for e in batch:
   qid=person_qids[e['id']]
   for title in primary_image_titles(entities.get(qid,{})):
    rows.append((e,qid,title))
  for pos in range(0,len(rows),20):
   if stop():break
   part=rows[pos:pos+20]
   try:
    pages=getpages(titles='|'.join('File:'+title for _,_,title in part))
   except Exception as ex:
    print('P18 exact file lookup',str(ex)[:140],flush=True);continue
   exact={norm(p.get('title','').removeprefix('File:')):p for p in pages}
   for e,qid,title in part:
    if stop():break
    page=exact.get(norm(title))
    if not page or not eligible_caption(page):continue
    m=metadata(page,allow_source_crop=True)
    if not m or (e['id'],m['source']) in attempted:continue
    m.update(kind='formal',sourceEvidence='wikidata-primary-image-P18',sourceName=e['name'],sourceQid=qid,reviewRequired=True)
    add(e,m)
def primary_image_titles(entity):
 if not isinstance(entity,dict):return []
 claims=entity.get('claims',{})
 if not isinstance(claims,dict):return []
 entries=claims.get('P18',[])
 if not isinstance(entries,list):return []
 result=[]
 for entry in entries:
  if not isinstance(entry,dict) or entry.get('rank')=='deprecated':continue
  snak=entry.get('mainsnak')
  if not isinstance(snak,dict) or snak.get('snaktype','value')!='value':continue
  dv=snak.get('datavalue')
  if not isinstance(dv,dict):continue
  name=dv.get('value')
  if not isinstance(name,str):continue
  name=name.strip().removeprefix('File:')
  if not re.fullmatch(r'[^|\r\n/\\]+\.(?:jpe?g|png|webp)',name,re.I):continue
  if name not in result:result.append(name)
 return result[:5]
def subcategory_candidates(e,names,phase):
 # Explore direct descendants of the canonical person's Commons category,
 # with distinct, bounded slices of recent-year and portrait subcategories.
 cat=categories.get(e['id'])
 if not cat:return [],True
 rows=api('commons.wikimedia.org',action='query',list='categorymembers',cmtitle='Category:'+cat,cmtype='subcat',cmlimit=100).get('query',{}).get('categorymembers',[])
 def rank(row):
  title=norm(row.get('title',''))
  portrait=bool(re.search(r'\b(portraits?|headshots?|official photos?)\b',title))
  years=[int(y) for y in re.findall(r'\b20\d{2}\b',title)]
  recent=max(years,default=0)
  return (not portrait,-recent,title)
 selected=[row for row in rows if re.search(r'\b(portraits?|headshots?|official photos?|202[0-9])\b',norm(row.get('title','')))]
 selected.sort(key=rank)
 found=[];seen=set();complete=True
 for row in selected[(phase-5)*2:(phase-4)*2]:
  if stop():complete=False;break
  try:
   pages=getpages(generator='categorymembers',gcmtitle=row['title'],gcmtype='file',gcmlimit=50)
  except Exception as ex:
   complete=False;print('Subcategory files',e['id'],str(ex)[:140],flush=True);continue
  for page in pages:
   ev=evidence_for(page,names)
   if not ev:continue
   m=metadata(page)
   if not m or (e['id'],m['source']) in attempted or m['source'] in seen:continue
   m.update(sourceEvidence=ev[0],sourceName=ev[1],qidCategory=cat,sourceSubcategory=row['title'])
   found.append(m);seen.add(m['source'])
 found.sort(key=lambda m:(m['kind']!='formal',m['kind']=='meeting'))
 return found,complete and not stop()
def named_filename_candidates(e,names,phase):
 # Discover photographs whose filenames use the person's canonical name,
 # without requiring English words such as portrait or headshot.
 # The query is discovery only. Source evidence, licenses and solo screening
 # are still required; never infer identity from the filename alone.
 if stop():return [],False
 if phase not in range(16,20):raise ValueError('invalid named search phase')
 name=names[0] if phase<18 else next((n for n in names[1:] if normalized_name(n)!=normalized_name(names[0])),names[0])
 if len(name.strip())<5:return [],True
 query='intitle:"'+name.replace('"','')+'" filetype:bitmap'
 offset=40*((phase-16)%2)
 pages=getpages(generator='search',gsrnamespace=6,gsrsearch=query,gsrlimit=40,gsroffset=offset)
 found=[];seen=set()
 for page in pages:
  if not eligible_caption(page):continue
  evidence=evidence_for(page,names)
  if not evidence or evidence[0]!='source-title-and-description':continue
  entry=metadata(page)
  if not entry or (e['id'],entry['source']) in attempted or entry['source'] in seen:continue
  entry.update(sourceEvidence=evidence[0],sourceName=evidence[1],sourceQid=person_qids.get(e['id']),reviewRequired=True,discoveryMethod='exact-name-filename')
  found.append(entry);seen.add(entry['source'])
 found.sort(key=lambda m:(m['kind']!='formal',m['kind']!='statement',m['kind']=='meeting'))
 return found,not stop()
def object_aware_candidates(e,phase):
 # Previously skipped P180 pages can contain one named human alongside
 # objects such as a flag or microphone. Use explicit item/type evidence.
 qid=person_qids.get(e['id'])
 if not qid:return [],True
 if stop():return [],False
 if phase not in range(20,24):raise ValueError('invalid object-aware phase')
 query='haswbstatement:P180='+qid+' filetype:bitmap'
 pages=getpages(generator='search',gsrnamespace=6,gsrsearch=query,gsrlimit=40,gsroffset=(phase-20)*40)
 possible=[]
 for page in pages:
  m=metadata(page,allow_source_crop=True)
  if m and eligible_caption(page) and (e['id'],m['source']) not in attempted and isinstance(page.get('pageid'),int) and page['pageid']>0:
   possible.append((page,m))
 found=[]
 for offset in range(0,len(possible),15):
  if stop():return found,False
  batch=possible[offset:offset+15]
  mids=['M'+str(p['pageid']) for p,_ in batch]
  result=api('commons.wikimedia.org',action='wbgetentities',ids='|'.join(mids),props='claims').get('entities',{})
  rows=[(p,m,mid,depicts_ids(result.get(mid,{}))) for (p,m),mid in zip(batch,mids)]
  extras={item for _,_,_,items in rows if qid in items for item in items-{qid}}
  allowed=resolve_objects(extras,api,stop,object_cache)
  if stop():return found,False
  for p,m,mid,items in rows:
   if not single_named_subject(items,qid,allowed):continue
   m.update(sourceEvidence='commons-depicts-statement',sourceName=e['name'],sourceQid=qid,sourceMediaInfo=mid,singleStructuredSubject=True,sourceDepictedObjects=sorted(items-{qid}),discoveryMethod='structured-objects',reviewRequired=True)
   found.append(m)
 found.sort(key=lambda m:(m['kind']!='formal',m['kind']=='meeting'))
 return found,not stop()
def candidates(e,phase):
 name=e['title'].split(' (')[0]
 ar=e['name']
 # Alternative transliterations are explicit query variants, not inferred identities.
 sy={
 'p001':['Ahmed al-Sharaa','Ahmad al-Sharaa','Ahmed al Sharaa','Ahmad al Sharaa'],
 'p002':['Asaad al-Shaibani','Asaad al Shibani','Asaad Hassan al-Shaibani','Asaad al-Sheibani'],
 'p003':['Murhaf Abu Qasra','Murhaf Abu Qasrah'],
 'p004':['Anas Khattab','Anas Hasan Khattab'],
 'p005':['Mohammed al-Bashir','Mohammad al-Bashir'],
 'p006':['Hind Kabawat','Hind Qabawat'],
 'p007':['Raed al-Saleh','Raed Saleh'],
 'p008':['Mazhar al-Wais','Mazhar al-Weis']}
 names=list(dict.fromkeys([name,ar]+sy.get(e['id'],[])+canonical_labels.get(e['id'],[])))
 if phase>=20:return object_aware_candidates(e,phase)
 if phase>=16:return named_filename_candidates(e,names,phase)
 if phase>=8:
  found=structured_candidates(e,phase)
  found=[m for m in found if m.get('singleStructuredSubject') is True]
  found.sort(key=lambda m:(m['kind']!='formal',m['kind']=='meeting'))
  return found,not stop()
 if phase>=5:return subcategory_candidates(e,names,phase)
 have={v.get('kind') for v in groups[e['id']]['variants']}
 # Search portrait/headshot first rather than meetings, which overwhelmingly yield group frames.
 queries=[(name,'portrait',0),(ar,'صورة شخصية',0),(name,'headshot',0),(names[min(2,len(names)-1)],'portrait',0),(name,'speech',0)]
 q,term,offset=queries[phase%len(queries)]
 if len(q.strip())<3:return [],False
 search='"'+q.replace('"','')+'" '+term+' filetype:bitmap'
 if phase in (0,2,3):search+=' intitle:"'+q.replace('"','')+'"'
 structured=[];complete=True
 try:structured=structured_candidates(e,phase)
 except Exception as ex:
  complete=False;print('Structured source search',e['id'],str(ex)[:140],flush=True)
 result=[]
 if phase==0 and categories.get(e['id']):
  try:result.extend(getpages(generator='categorymembers',gcmtitle='Category:'+categories[e['id']],gcmtype='file',gcmlimit=40))
  except Exception as ex:
   complete=False;print('Category files',e['id'],str(ex)[:100],flush=True)
 if not stop():
  try:result.extend(getpages(generator='search',gsrnamespace=6,gsrsearch=search,gsrlimit=30,gsroffset=offset))
  except Exception as ex:
   complete=False;print('Text source search',e['id'],str(ex)[:140],flush=True)
 else:complete=False
 found=list(structured)
 seen={m['source'] for m in found}
 for page in result:
  ev=evidence_for(page,names)
  if not ev:continue
  m=metadata(page)
  if m and (e['id'],m['source']) not in attempted and m['source'] not in seen:
   m['sourceEvidence']=ev[0];m['sourceName']=ev[1];m['qidCategory']=categories.get(e['id'],'');found.append(m);seen.add(m['source'])
 found.sort(key=lambda m:(m['kind']!='formal',not m.get('singleStructuredSubject',False),m['kind']=='meeting',m['kind'] in have,m.get('sourceEvidence')!='commons-depicts-statement'))
 return found,complete and not stop()
def retry_formal_framing():
 # Retry only previously rejected formal sources, not all failed group photos.
 # Each file is revalidated against live metadata and the revised framing rule.
 if old.get('framingRetryVersion')==1:return
 rows={}
 for d in old.get('rejectionLedger',[])+prior_details:
  gid=d.get('id');source=d.get('source','')
  if gid not in byid or d.get('reason')!='tight framing':continue
  if len(groups[gid]['variants'])>=5:continue
  u=urllib.parse.urlsplit(source)
  if u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:'):continue
  title=urllib.parse.unquote(u.path[len('/wiki/'):])
  if '|' in title or '\n' in title or classify(title)!='formal':continue
  if any(v.get('source')==source for v in groups[gid]['variants']+groups[gid]['legacy']):continue
  rows[(gid,source)]=title
 ordered=sorted(rows.items(),key=lambda x:(byid[x[0][0]]['country']!='سورية',len(groups[x[0][0]]['variants'])))
 print('Previously rejected formal close-ups eligible for retry:',len(ordered),flush=True)
 for off in range(0,len(ordered),15):
  if stop():break
  part=ordered[off:off+15]
  try:
   pages=getpages(titles='|'.join(dict.fromkeys(t for _,t in part)))
   exact={norm(p['title']):p for p in pages}
   ids=['M'+str(p['pageid']) for p in pages if isinstance(p.get('pageid'),int)]
   entities=api('commons.wikimedia.org',action='wbgetentities',ids='|'.join(ids),props='claims').get('entities',{}) if ids else {}
   for (gid,source),title in part:
    if stop():break
    e=byid[gid];page=exact.get(norm(title))
    if not page or not eligible_caption(page):continue
    m=metadata(page)
    if not m or m['kind']!='formal' or source_key(m['source'])!=source_key(source):continue
    qid=person_qids.get(gid)
    structured=bool(qid and exact_depiction(entities.get('M'+str(page['pageid']),{}),qid))
    ev=evidence_for(page,[e['title'].split(' (')[0],e['name']]+canonical_labels.get(gid,[]))
    if not structured and not ev:continue
    m.update(sourceEvidence='commons-depicts-statement' if structured else ev[0],sourceName=e['name'] if structured else ev[1],sourceQid=qid,reviewRequired=True)
    attempted.discard((gid,source));attempted.discard((gid,m['source']))
    before=len(groups[gid]['variants'])
    add(e,m)
    if len(groups[gid]['variants'])>before:stats['formal framing recovered']+=1
  except Exception as ex:
   print('Formal framing retry batch',str(ex)[:140],flush=True)

# Reconsider only files rejected before download solely by the old event rule.
# Distinct exposures from the same occasion are useful; exact and crop
# duplicates, poor framing, groups and unresolved attribution remain blocked.
event_retry_ledger={tuple(x) for x in old.get('distinctFrameRetryLedger',[]) if isinstance(x,list) and len(x)==2}
def retry_distinct_frames():
 latest={(d.get('id'),d.get('source')):d for d in old.get('rejectionLedger',[])+prior_details}
 pending={}
 for (gid,source),d in latest.items():
  if gid not in byid or not source or d.get('reason')!='same event' or (gid,source) in event_retry_ledger:continue
  if len(groups[gid]['variants'])>=5:continue
  u=urllib.parse.urlsplit(source)
  if u.scheme!='https' or u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:') or u.query or u.fragment:continue
  title=urllib.parse.unquote(u.path[len('/wiki/'):])
  if not title or '|' in title or '\n' in title:continue
  if any(source_key(v.get('source',''))==source_key(source) for v in groups[gid]['variants']+groups[gid]['legacy']):continue
  pending.setdefault(gid,[]).append((gid,source,title))
 for rows in pending.values():
  rows.sort(key=lambda t:(classify(t[2])!='formal',classify(t[2])!='statement',t[2]))
 ordered=[]
 while any(pending.values()):
  for e in ranked():
   rows=pending.get(e['id'],[])
   if rows:ordered.append(rows.pop(0))
 print('Previously skipped distinct-frame sources:',len(ordered),flush=True)
 for off in range(0,len(ordered),15):
  if stop():break
  part=[r for r in ordered[off:off+15] if len(groups[r[0]]['variants'])<5]
  if not part:continue
  try:
   pages=getpages(titles='|'.join(dict.fromkeys(t for _,_,t in part)))
   exact={norm(p['title']):p for p in pages}
   ids=['M'+str(p['pageid']) for p in pages if isinstance(p.get('pageid'),int)]
   entities=api('commons.wikimedia.org',action='wbgetentities',ids='|'.join(ids),props='claims').get('entities',{}) if ids else {}
   for gid,source,title in part:
    if stop():break
    if len(groups[gid]['variants'])>=5:continue
    marker=(gid,source);page=exact.get(norm(title))
    if not page:continue
    m=metadata(page,allow_source_crop=True)
    if not m or not eligible_caption(page) or source_key(m['source'])!=source_key(source):
     event_retry_ledger.add(marker);continue
    e=byid[gid];qid=person_qids.get(gid)
    depicts=depicts_ids(entities.get('M'+str(page['pageid']),{}))
    structured=bool(qid and depicts=={qid})
    ev=evidence_for(page,[e['title'].split(' (')[0],e['name']]+canonical_labels.get(gid,[]))
    if not structured and (m.get('sourceCrop') or not ev or ev[0] not in ('source-title-and-description','source-leading-description')):
     event_retry_ledger.add(marker);continue
    m.update(distinctFrameRetry=True,sourceEvidence='commons-depicts-statement' if structured else ev[0],sourceName=e['name'] if structured else ev[1],sourceQid=qid,reviewRequired=True)
    attempted.discard(marker);attempted.discard((gid,m['source']))
    n=len(groups[gid]['variants']);start=len(details)
    add(e,m)
    if len(groups[gid]['variants'])>n:
     stats['distinct-frame recovered']+=1;event_retry_ledger.add(marker)
    elif any(d.get('reason') in quality_failures for d in details[start:]):
     event_retry_ledger.add(marker)
  except Exception as ex:
   print('Distinct-frame metadata retry',str(ex)[:140],flush=True)
# Exact researched leads come before expensive index queries. Source title,
# metadata, identity evidence, licenses, original resolution and solo checks
# are unchanged. One metadata request serves up to twenty file names.
exact_lead_ledger={tuple(x) for x in old.get('exactLeadLedger',[]) if isinstance(x,list) and len(x)==2}
target_path=root/'catalog/targeted_sources.json'
if target_path.exists():
 target_rows=json.loads(target_path.read_text())
 known_sources={(gid,source_key(v['source'])) for gid,g in groups.items() for v in g['variants']+g['legacy'] if v.get('source')}
 queue=[v for v in target_rows if v['id'] in byid and len(groups[v['id']]['variants'])<5 and (v['id'],norm(v['title'])) not in exact_lead_ledger and (v['id'],norm(v['title'])) not in known_sources]
 rank={e['id']:i for i,e in enumerate(ranked())}
 queue.sort(key=lambda v:rank[v['id']])
 exact_checked=0
 for off in range(0,len(queue),20):
  if stop():break
  part=queue[off:off+20]
  try:
   pages=getpages(titles='|'.join(dict.fromkeys('File:'+v['title'] for v in part)))
   exact={norm(p.get('title','').removeprefix('File:')):p for p in pages}
   mids=['M'+str(p['pageid']) for p in pages if type(p.get('pageid')) is int and p['pageid']>0]
   entities=api('commons.wikimedia.org',action='wbgetentities',ids='|'.join(mids),props='claims').get('entities',{}) if mids else {}
   for v in part:
    if stop():break
    gid=v['id'];mark=(gid,norm(v['title']))
    if len(groups[gid]['variants'])>=5:continue
    page=exact.get(mark[1])
    if not page:continue
    exact_checked+=1
    m=metadata(page,allow_source_crop=True)
    if not m or not eligible_caption(page):
     exact_lead_ledger.add(mark);continue
    qid=person_qids.get(gid);depicts=depicts_ids(entities.get('M'+str(page.get('pageid')),{}))
    structured=bool(qid and depicts=={qid})
    e=byid[gid]
    ev=evidence_for(page,[e['title'].split(' (')[0],e['name']]+canonical_labels.get(gid,[]))
    if depicts and qid and qid not in depicts:
     exact_lead_ledger.add(mark);continue
    if not structured and (m.get('sourceCrop') or not ev or ev[0] not in ('source-title-and-description','source-leading-description')):
     if entities:exact_lead_ledger.add(mark)
     continue
    if (gid,m['source']) in attempted:
     exact_lead_ledger.add(mark);continue
    m.update(sourceEvidence='commons-depicts-statement' if structured else ev[0],sourceName=e['name'] if structured else ev[1],sourceQid=qid,reviewRequired=True)
    if v.get('kind')=='formal' and classify(page.get('title',''))=='formal':m['kind']='formal'
    start=len(details);count=len(groups[gid]['variants'])
    add(e,m)
    if len(groups[gid]['variants'])>count or any(d.get('reason') in quality_failures for d in details[start:]):exact_lead_ledger.add(mark)
  except Exception as ex:
   print('Exact lead batch deferred',str(ex)[:140],flush=True)
 print('Exact source leads:',len(queue),'checked:',exact_checked,'durable:',len(exact_lead_ledger),flush=True)
# Bulk discovery gets a first pass before the slower per-person fallbacks.
from bulk_portrait_discovery import discover as discover_bulk_portraits
bulk_ledger={x for x in old.get('bulkPortraitLedger',[]) if isinstance(x,str) and x.startswith('v1|')}
def bulk_durable(gid,source):
 return (gid,source) in durable_attempts or any(v.get('source')==source for v in groups[gid]['variants']+groups[gid]['legacy']) or any(d.get('id')==gid and d.get('source')==source and d.get('reason') in quality_failures for d in details)
bulk_queries=discover_bulk_portraits(seed,person_qids,api,getpages,metadata,eligible_caption,depicts_ids,resolve_objects,single_named_subject,object_cache,add,stop,bulk_durable,lambda gid:len(groups[gid]['variants']),bulk_ledger)
print('Bulk canonical queries:',bulk_queries,'completed:',len(bulk_ledger),flush=True)
from language_portraits import collect as collect_language_portraits
language_ledger = {tuple(pair) for pair in old.get('languageLeadLedger', [])}
collect_language_portraits([e for e in ranked() if len(groups[e['id']]['variants']) < 5],
                          person_qids, canonical_labels, api, getpages, metadata, evidence_for,
                          eligible_caption, durable_attempts, add, stop, language_ledger)
from regional_portraits import discover as discover_regional_portraits
regional_ledger={tuple(pair) for pair in old.get('regionalPortraitLedger',[]) if isinstance(pair,list) and len(pair)==2}
def regional_durable(gid,source):
 marker=(gid,source)
 return marker in durable_attempts or any(v.get('source')==source for v in groups[gid]['variants']+groups[gid]['legacy']) or any(d.get('id')==gid and d.get('source')==source and d.get('reason') in quality_failures for d in details)
regional_queries=discover_regional_portraits(ranked(),person_qids,api,getpages,metadata,evidence_for,eligible_caption,add,stop,regional_ledger,regional_durable,lambda gid:len(groups[gid]['variants']))
print('Regional portrait queries:',regional_queries,'completed:',len(regional_ledger),flush=True)
retry_distinct_frames()
retry_formal_framing()
primary_portraits()
# A maximum of three downloads per person per round prevents one name
# from consuming the entire batch. All existing quality rules stay active.
# Rotate the search starting phase each completed batch; avoid exhausting the
# entire time budget on the same first page repeatedly.
start_phase=old.get('nextSearchPhase',0) if old.get('searchPhaseCount')==24 else 20
if type(start_phase) is not int or not 0<=start_phase<24:start_phase=20
for phase in [(start_phase+i)%24 for i in range(24)]:
 for e in ranked():
  if stop():break
  if len(groups[e['id']]['variants'])>=5:continue
  if (e['id'],phase) in search_ledger:continue
  try:
   count=0; exhausted=True
   options,complete=candidates(e,phase)
   for m in options:
    if stop() or count>=3:
     exhausted=False;break
    if (e['id'],m['source']) in attempted:continue
    before=download_count;n=len(groups[e['id']]['variants']);detail_start=len(details)
    add(e,m);count+=download_count-before
    marker=(e['id'],m['source'])
    if len(groups[e['id']]['variants'])>n or any(d.get('reason') in quality_failures for d in details[detail_start:] if (d.get('id'),d.get('source'))==marker):
     durable_attempts.add(marker)
    if len(groups[e['id']]['variants'])>=5:break
   # Mark fully exhausted pages, including empty ones, within this search cycle.
   # Partial queries and transient failures remain retryable. Reset the ledger
   # explicitly on a new search version or after the full cycle is exhausted.
   if complete and exhausted and not stop() and all((e['id'],m['source']) in durable_attempts for m in options):
    search_ledger.add((e['id'],phase))
  except Exception as ex:
   details.append({'id':e['id'],'reason':str(ex)[:180]});print('Candidate lookup',e['id'],str(ex)[:140],flush=True)
 if stop():break
catalog=list(groups.values())
# An automated single-face screen is not proof that no other person is visible.
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
ledger={(d['id'],d['source']):d for d in old.get('rejectionLedger',[])+prior_details+details if d.get('reason') in quality_failures and d.get('id') and d.get('source')}
report=dict(exactLeadLedger=[list(x) for x in sorted(exact_lead_ledger)],bulkPortraitLedger=sorted(bulk_ledger),bulkPortraitQueries=bulk_queries,regionalPortraitLedger=[list(x) for x in sorted(regional_ledger)],regionalPortraitQueries=regional_queries,distinctFrameRetryLedger=[list(x) for x in sorted(event_retry_ledger)],languageLeadLedger=sorted(language_ledger),soloPolicyVersion=1,portraitSearchVersion=6,searchPhaseCount=24,nextSearchPhase=(start_phase+1)%24,targetNewCandidates=target_new,targetReached=stats['new']>=target_new,batchShortfall=max(0,target_new-stats['new']),framingRetryVersion=1,soloAudit=solo_baseline['soloAudit'],canonicalPeople={gid:dict(qid=q,title=byid[gid]['title'],category=categories.get(gid,''),labels=canonical_labels.get(gid,[])) for gid,q in person_qids.items()},structuredSearchLedger=[list(x) for x in sorted(search_ledger)],skippedCompletedSearches=initial_searches,editorialReview=reviewed['editorialReview'],coverage={x['id']:len(x['variants']) for x in catalog},rejectionLedger=list(ledger.values()),skippedKnown=initial_attempts,names=len(seed),legacy=sum(len(x['legacy']) for x in catalog),newPhotos=sum(len(x['variants']) for x in catalog),addedThisBuild=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups','rejectionLedger','coverage','structuredSearchLedger','canonicalPeople','languageLeadLedger','distinctFrameRetryLedger')},flush=True)
