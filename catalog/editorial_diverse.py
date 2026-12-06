"""Editorial multi-photo catalog. Preserve previous pictures only as explicitly labelled legacy; no fake upscaling or identity recognition."""
import json, pathlib, urllib.request, urllib.parse, urllib.error, time, io, re, html, zipfile, hashlib, collections
from PIL import Image,ImageOps
import cv2,numpy as np
root=pathlib.Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets';out=assets/'portraits';out.mkdir(exist_ok=True)
seed=json.loads((root/'catalog/seed.json').read_text())
prev=root/'previous';old=json.loads((prev/'catalog-report.json').read_text())
byid={e['id']:e for e in seed};groups={e['id']:{'id':e['id'],'variants':[],'legacy':[]} for e in seed}
agent='MidanStudio/1.5.1 (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
limited=False;requests=0;download_count=0;max_downloads=45
stats=collections.Counter();details=[];hashes=set()
# Preserve existing bytes and move repeated-event pictures to the optional review section.
demote={'p027-v3','p027-v4','p027-v5','p066-v3','p066-v4'}
with zipfile.ZipFile(prev/'Midan-Studio-v1.5.0-unsigned.apk') as z:
 for group in old['groups']:
  for k in ('variants','legacy'):
   for v in group[k]:
    ident=v['id']
    for suffix in ('.jpg','-thumb.jpg'):
     n=ident+suffix;(out/n).write_bytes(z.read('assets/portraits/'+n))
    target='legacy' if k=='legacy' or ident in demote else 'variants'
    groups[group['id']][target].append(dict(v,reviewReason='لقطات متقاربة من المناسبة نفسها') if ident in demote else v)
    stats['preserved '+target]+=1
attempted=set()
def get(host,path,maxsize=8_000_000):
 global limited,requests
 if limited:raise ValueError('rate limit cooldown')
 time.sleep(.8);requests+=1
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
 s=s.casefold()
 if re.search(r'press conference|press briefing|speaks|speech|statement|address(?:es)?|microphone|podium',s):return 'statement'
 if re.search(r'meets|meeting|talks|bilateral|summit|delegation',s):return 'meeting'
 if re.search(r'visit|tour|arrival|walk|inspection',s):return 'field'
 if re.search(r'portrait|official photo',s):return 'formal'
 return 'general'
def metadata(page):
 if not re.search(r'\.(jpe?g|png|webp)$',page.get('title',''),re.I):return None
 if re.search(r'\b(poster|reward|map|flag|signature|logo|stamp|coin|caricature|headshot|crop(?:ped)?\d*)\b',page.get('title',''),re.I):return None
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
 return dict(urls=urls,author=author,license=lic,licenseUrl=licurl,source=src,restrictions=restr,kind=classify(page.get('title','')),pageid=page.get('pageid'))
face=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
def quality(im):
 w,h=im.size
 if min(w,h)<1080 or max(w,h)<1920:return 'resolution'
 a=np.array(im.convert('L').resize((max(1,round(w*1000/max(w,h))),max(1,round(h*1000/max(w,h))))))
 ah,aw=a.shape
 if cv2.Laplacian(a,cv2.CV_64F).var()<45:return 'blur'
 faces=face.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(faces)==0:return 'no reliable face framing'
 if len(faces)>3:return 'crowd'
 if max(f[3] for f in faces)<ah*.085:return 'subject too distant'
 for x,y,fw,fh in faces:
  if fh>ah*.34 or fw>aw*.40 or y<ah*.045 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.72:return 'tight framing'
  crop=a[y:y+fh,x:x+fw]
  if cv2.Laplacian(crop,cv2.CV_64F).var()<35:return 'soft face'
 return ''
def save(im,path,size,q):
 im=im.copy();im.thumbnail((size,size),Image.Resampling.LANCZOS);im.save(path,'JPEG',quality=q,optimize=True)
def event_key(source):
 t=urllib.parse.unquote(source).split('File:')[-1].casefold()
 t=re.sub(r'\.(jpg|jpeg|png|webp)
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 group=groups[e['id']]
 marker=(e['id'],m['source'])
 if marker in attempted:return
 attempted.add(marker)
 if any(event_key(v['source'])==event_key(m['source']) for v in group['variants']):stats['same event']+=1;return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   sig=dhash(im)
   for v in group['variants']:
    with Image.open(out/(v['id']+'.jpg')) as previm:
     if (sig^dhash(previm)).bit_count()<=6:stats['near duplicate']+=1;return
   if min(im.size)*min(1,3200/max(im.size))<1080:stats['post-resize resolution']+=1;return
   hashes.add(digest)
   n=1
   while (out/(e['id']+'-v'+str(n)+'.jpg')).exists():n+=1
   ident=e['id']+'-v'+str(n)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# First recover uncropped versions of exact previously attributed files, then
# search Commons for the exact public name. Do not equate name matches with
# verified facial identity; these remain source-linked candidates for review.
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:(len(groups[e['id']]['variants']),priority.index(e['country']) if e['country'] in priority else len(priority)))
candidates={}
for e in order:
 if limited or requests>=140:break
 group=groups[e['id']]
 if len(group['variants'])>=5:continue
 titles=[]
 for v in group['legacy']:
  name=urllib.parse.unquote(v.get('source','')).split('File:')[-1].replace('_',' ')
  cleaned=re.sub(r'[\s_]*\((?:cropped?\d*|مقصوصة|crop\d*)\)', '', name,flags=re.I)
  if cleaned!=name:titles.append('File:'+cleaned)
  elif re.search(r'\.(jpg|jpeg|png|webp)$',name,re.I):titles.append('File:'+name)
 pages={}
 try:
  if titles:
   r=api('commons.wikimedia.org',action='query',titles='|'.join(dict.fromkeys(titles)),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for x in r.get('query',{}).get('pages',{}).values():pages[x.get('pageid',-1)]=x
  # Exact original filenames and direct source title, plus explicit name query.
  # Quoted title matches only; avoid unrelated files matching generic terms.
  name=e['title'].split(' (')[0]
  if len(name)>=8 and not limited:
   r=api('commons.wikimedia.org',action='query',generator='search',gsrnamespace=6,gsrsearch='"'+name+'" filetype:bitmap',gsrlimit=12,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for x in r.get('query',{}).get('pages',{}).values():
    if norm(name) in norm(x.get('title','')):pages.setdefault(x.get('pageid',-1),x)
  options=[]
  for x in pages.values():
   m=metadata(x)
   if m:options.append(m)
  options.sort(key=lambda m:(m['kind'] not in ('statement','formal'),m['kind']=='general'))
  candidates[e['id']]=options[:6]
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Candidate lookup',e['id'],str(ex)[:120],flush=True)
# Round-robin across names before adding extra images for already-covered people.
for roundn in range(3):
 for e in order:
  if limited or download_count>=max_downloads:break
  opts=candidates.get(e['id'],[])
  if len(groups[e['id']]['variants'])>=5:continue
  for m in opts:
   if (e['id'],m['source']) in attempted:continue
   n=len(groups[e['id']]['variants']);add(e,m)
   if len(groups[e['id']]['variants'])>n or limited or download_count>=max_downloads:break
 if limited or download_count>=max_downloads:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=sum(len(x['legacy']) for x in catalog),newPhotos=sum(len(x['variants']) for x in catalog),addedThisBuild=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,page.get('title',''),re.I):return None
 if re.search(r'(?:\bposter\b|\breward\b|\bmap\b|\bflag\b|\bsignature\b|\blogo\b|\bstamp\b|\bcoin\b|\bcaricature\b|\bheadshot\b|\bcrop(?:ped)?\d*\b)',page.get('title',''),re.I):return None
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
 return dict(urls=urls,author=author,license=lic,licenseUrl=licurl,source=src,restrictions=restr,kind=classify(page.get('title','')),pageid=page.get('pageid'))
face=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
def quality(im):
 w,h=im.size
 if min(w,h)<1080 or max(w,h)<1920:return 'resolution'
 a=np.array(im.convert('L').resize((max(1,round(w*1000/max(w,h))),max(1,round(h*1000/max(w,h))))))
 ah,aw=a.shape
 if cv2.Laplacian(a,cv2.CV_64F).var()<45:return 'blur'
 faces=face.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(faces)==0:return 'no reliable face framing'
 if len(faces)>3:return 'crowd'
 for x,y,fw,fh in faces:
  if fh>ah*.34 or fw>aw*.40 or y<ah*.045 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.72:return 'tight framing'
  crop=a[y:y+fh,x:x+fw]
  if cv2.Laplacian(crop,cv2.CV_64F).var()<35:return 'soft face'
 return ''
def save(im,path,size,q):
 im=im.copy();im.thumbnail((size,size),Image.Resampling.LANCZOS);im.save(path,'JPEG',quality=q,optimize=True)
def add(e,m):
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,'',t)
 t=re.sub(r'[_ ]*\([0-9]{1,14}\)
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,page.get('title',''),re.I):return None
 if re.search(r'(?:\bposter\b|\breward\b|\bmap\b|\bflag\b|\bsignature\b|\blogo\b|\bstamp\b|\bcoin\b|\bcaricature\b|\bheadshot\b|\bcrop(?:ped)?\d*\b)',page.get('title',''),re.I):return None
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
 return dict(urls=urls,author=author,license=lic,licenseUrl=licurl,source=src,restrictions=restr,kind=classify(page.get('title','')),pageid=page.get('pageid'))
face=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
def quality(im):
 w,h=im.size
 if min(w,h)<1080 or max(w,h)<1920:return 'resolution'
 a=np.array(im.convert('L').resize((max(1,round(w*1000/max(w,h))),max(1,round(h*1000/max(w,h))))))
 ah,aw=a.shape
 if cv2.Laplacian(a,cv2.CV_64F).var()<45:return 'blur'
 faces=face.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(faces)==0:return 'no reliable face framing'
 if len(faces)>3:return 'crowd'
 for x,y,fw,fh in faces:
  if fh>ah*.34 or fw>aw*.40 or y<ah*.045 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.72:return 'tight framing'
  crop=a[y:y+fh,x:x+fw]
  if cv2.Laplacian(crop,cv2.CV_64F).var()<35:return 'soft face'
 return ''
def save(im,path,size,q):
 im=im.copy();im.thumbnail((size,size),Image.Resampling.LANCZOS);im.save(path,'JPEG',quality=q,optimize=True)
def add(e,m):
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,'',t)
 t=re.sub(r'[_ ]+\d{1,14}
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,page.get('title',''),re.I):return None
 if re.search(r'(?:\bposter\b|\breward\b|\bmap\b|\bflag\b|\bsignature\b|\blogo\b|\bstamp\b|\bcoin\b|\bcaricature\b|\bheadshot\b|\bcrop(?:ped)?\d*\b)',page.get('title',''),re.I):return None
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
 return dict(urls=urls,author=author,license=lic,licenseUrl=licurl,source=src,restrictions=restr,kind=classify(page.get('title','')),pageid=page.get('pageid'))
face=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
def quality(im):
 w,h=im.size
 if min(w,h)<1080 or max(w,h)<1920:return 'resolution'
 a=np.array(im.convert('L').resize((max(1,round(w*1000/max(w,h))),max(1,round(h*1000/max(w,h))))))
 ah,aw=a.shape
 if cv2.Laplacian(a,cv2.CV_64F).var()<45:return 'blur'
 faces=face.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(faces)==0:return 'no reliable face framing'
 if len(faces)>3:return 'crowd'
 for x,y,fw,fh in faces:
  if fh>ah*.34 or fw>aw*.40 or y<ah*.045 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.72:return 'tight framing'
  crop=a[y:y+fh,x:x+fw]
  if cv2.Laplacian(crop,cv2.CV_64F).var()<35:return 'soft face'
 return ''
def save(im,path,size,q):
 im=im.copy();im.thumbnail((size,size),Image.Resampling.LANCZOS);im.save(path,'JPEG',quality=q,optimize=True)
def add(e,m):
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,'',t)
 return re.sub(r'\s+',' ',t.replace('_',' ')).strip()
def dhash(im):
 a=np.asarray(im.convert('L').resize((9,8)),dtype=np.int16)
 return sum(int(v)<<i for i,v in enumerate((a[:,1:]>a[:,:-1]).flatten()))
def add(e,m):
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
,page.get('title',''),re.I):return None
 if re.search(r'(?:\bposter\b|\breward\b|\bmap\b|\bflag\b|\bsignature\b|\blogo\b|\bstamp\b|\bcoin\b|\bcaricature\b|\bheadshot\b|\bcrop(?:ped)?\d*\b)',page.get('title',''),re.I):return None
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
 return dict(urls=urls,author=author,license=lic,licenseUrl=licurl,source=src,restrictions=restr,kind=classify(page.get('title','')),pageid=page.get('pageid'))
face=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
def quality(im):
 w,h=im.size
 if min(w,h)<1080 or max(w,h)<1920:return 'resolution'
 a=np.array(im.convert('L').resize((max(1,round(w*1000/max(w,h))),max(1,round(h*1000/max(w,h))))))
 ah,aw=a.shape
 if cv2.Laplacian(a,cv2.CV_64F).var()<45:return 'blur'
 faces=face.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))
 if len(faces)==0:return 'no reliable face framing'
 if len(faces)>3:return 'crowd'
 for x,y,fw,fh in faces:
  if fh>ah*.34 or fw>aw*.40 or y<ah*.045 or x<aw*.025 or x+fw>aw*.975 or y+fh>ah*.72:return 'tight framing'
  crop=a[y:y+fh,x:x+fw]
  if cv2.Laplacian(crop,cv2.CV_64F).var()<35:return 'soft face'
 return ''
def save(im,path,size,q):
 im=im.copy();im.thumbnail((size,size),Image.Resampling.LANCZOS);im.save(path,'JPEG',quality=q,optimize=True)
def add(e,m):
 global download_count
 if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:return
 if m['source'] in {v['source'] for v in groups[e['id']]['variants']}:return
 download_count+=1
 for url in m['urls']:
  if limited:return
  try:
   u=urllib.parse.urlsplit(url);raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
   im=Image.open(io.BytesIO(raw))
   if im.width*im.height>60_000_000:raise ValueError('pixel count')
   im=ImageOps.exif_transpose(im).convert('RGB');reason=quality(im)
   if reason:
    stats['rejected '+reason]+=1;details.append({'id':e['id'],'source':m['source'],'reason':reason})
    if reason=='resolution' and url!=m['urls'][-1]:continue
    return
   digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if digest in hashes:stats['duplicate']+=1;return
   hashes.add(digest);ident=e['id']+'-v'+str(len(groups[e['id']]['variants'])+1)
   save(im,out/(ident+'.jpg'),3200,92);save(im,out/(ident+'-thumb.jpg'),320,88)
   with Image.open(out/(ident+'.jpg')) as p:width,height=p.size
   v={k:v for k,v in m.items() if k not in ('urls','pageid')};v.update(id=ident,asset=True,width=width,height=height,quality='auto-screened')
   groups[e['id']]['variants'].append(v);stats['new']+=1;print('Accepted',ident,width,height,v['kind'],flush=True);return
  except Exception as ex:
   details.append({'id':e['id'],'source':m['source'],'reason':str(ex)[:160]})
   if limited:return
# Resolve the exact QID and Commons category, not fuzzy names.
qid={a['id']:a['qid'] for a in old['assets'] if re.fullmatch(r'Q\d+',str(a.get('qid','')))}
priority=['سورية','قطر','السعودية','الأردن','تركيا','الولايات المتحدة','ألمانيا','سويسرا','فرنسا','روسيا','الإمارات','العراق','لبنان']
order=sorted(seed,key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
# One bounded batch: prioritize Syrian public figures, then the regional and international catalog.
for e in order:
 if limited or download_count>=max_downloads:break
 try:
  q=qid.get(e['id'])
  if not q:
   pages=api('en.wikipedia.org',action='query',prop='pageprops',ppprop='wikibase_item',redirects=1,titles=e['title'])['query']['pages'];q=next(iter(pages.values())).get('pageprops',{}).get('wikibase_item')
  if not q or not re.fullmatch(r'Q\d+',q):continue
  entity=api('www.wikidata.org',action='wbgetentities',ids=q,props='claims|sitelinks|labels|aliases',languages='en')['entities'][q]
  claims=entity.get('claims',{})
  def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
  if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
  files=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
  cats=[v for v in vals('P373') if isinstance(v,str)]
  labels=[e['title'].split(' (')[0],entity.get('labels',{}).get('en',{}).get('value','')]+[a.get('value','') for a in entity.get('aliases',{}).get('en',[])]
  names=[norm(x) for x in labels if len(x.strip())>=8]
  pages={}
  if files:
   result=api('commons.wikimedia.org',action='query',titles='|'.join('File:'+x for x in files[:10]),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,redirects=1)
   for p in result.get('query',{}).get('pages',{}).values():pages[p.get('pageid',-1)]=p
  if cats and not limited:
   result=api('commons.wikimedia.org',action='query',generator='categorymembers',gcmtitle='Category:'+cats[0].removeprefix('Category:'),gcmtype='file',gcmlimit=30,prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560)
   for p in result.get('query',{}).get('pages',{}).values():
    # Direct category plus exact name in filename; no guessing a person from pixels.
    if any(n in norm(p.get('title','')) for n in names):pages.setdefault(p.get('pageid',-1),p)
  candidates=[]
  for p in pages.values():
   if re.search(r'\b(cropped|crop|headshot|avatar|signature|logo|stamp|coin)\b',p.get('title',''),re.I):continue
   m=metadata(p)
   if m:candidates.append(m)
  # Prefer wide, distinct contexts, not five copies of the same official portrait.
  candidates.sort(key=lambda m:(m['kind']=='formal',m['kind']=='general'))
  used=set()
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   if m['kind'] not in used:
    before=len(groups[e['id']]['variants']);add(e,m)
    if len(groups[e['id']]['variants'])>before:used.add(m['kind'])
  for m in candidates:
   if limited or download_count>=max_downloads or len(groups[e['id']]['variants'])>=5:break
   add(e,m)
 except Exception as ex:
  details.append({'id':e['id'],'reason':str(ex)[:180]});print('Person lookup',e['id'],str(ex)[:120],flush=True)
 # Prevent long-running unbounded public API searches even when no candidates pass.
 if requests>=240:break
catalog=list(groups.values())
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s;p.write_text(s.replace(marker,'const bundledCatalog='+json.dumps(catalog,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_CATALOG */'))
report=dict(names=len(seed),legacy=stats['legacy'],newPhotos=stats['new'],peopleWithNew=sum(bool(x['variants']) for x in catalog),peopleWithFive=sum(len(x['variants'])>=5 for x in catalog),requests=requests,downloads=download_count,rateLimited=limited,stats=dict(stats),details=details,groups=catalog)
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('details','groups')},flush=True)
