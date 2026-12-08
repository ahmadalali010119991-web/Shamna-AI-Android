"""Audit provenance, quality and coverage without claiming facial identity verification."""
import argparse,collections,hashlib,html,io,json,pathlib,re,time,unicodedata,urllib.parse,urllib.request,urllib.error,zipfile
from PIL import Image,ImageOps,ImageFilter,ImageStat
from depicts_evidence import depicts_ids
parser=argparse.ArgumentParser()
parser.add_argument('--catalog',type=pathlib.Path,required=True)
parser.add_argument('--apk',type=pathlib.Path)
parser.add_argument('--photos',type=pathlib.Path)
parser.add_argument('--seed',type=pathlib.Path,default=pathlib.Path('catalog/seed.json'))
parser.add_argument('--out',type=pathlib.Path,default=pathlib.Path('photo-audit'))
parser.add_argument('--offline',action='store_true')
a=parser.parse_args()
assert bool(a.apk)!=bool(a.photos)
a.out.mkdir(parents=True,exist_ok=True)
data=json.loads(a.catalog.read_text());seed={x['id']:x for x in json.loads(a.seed.read_text())}
z=zipfile.ZipFile(a.apk) if a.apk else None
def read(n):return z.read('assets/portraits/'+n) if z else (a.photos/n).read_bytes()
def clean(s):return re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]*>',' ',str(s)))).strip()
def norm(s):
 s=unicodedata.normalize('NFKD',clean(s)).casefold()
 s=''.join(c for c in s if not unicodedata.combining(c))
 return re.sub(r'\s+',' ',re.sub(r'[_\-‐‑–—]+',' ',s)).strip()
def source_title(s):
 p=urllib.parse.urlsplit(s)
 if p.scheme!='https' or p.hostname!='commons.wikimedia.org' or not p.path.startswith('/wiki/File:'):return ''
 return urllib.parse.unquote(p.path[len('/wiki/'):]).replace('_',' ')
def match_name(text,names):
 text=norm(text)
 return next((n for n in names if len(norm(n))>=5 and re.search(r'(?<!\w)'+re.escape(norm(n))+r'(?!\w)',text)),None)
def val(m,k):return clean(m.get(k,{}).get('value',''))
def dhash(im):
 b=list(im.convert('L').resize((9,8)).getdata())
 return sum((1<<i) for i in range(64) if b[(i//8)*9+i%8]>b[(i//8)*9+i%8+1])
def allowed(lic,author,link):
 public=bool(re.fullmatch(r'CC0(?: 1.0)?|Public domain',lic,re.I))
 return public or bool(author and link and (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) or lic in {'Attribution','GODL-India','OGL 3','OGL-om 1.0','European Parliament'}))
records=[];hashes={};near={};titlemap={}
canonical=data.get('canonicalPeople',{})
for group in data['groups']:
 e=seed[group['id']]
 for v in group['variants']:
  row={'personId':e['id'],'person':e['name'],'country':e['country'],'photoId':v['id'],'kind':v.get('kind'),'source':v.get('source',''),'license':v.get('license',''),'author':v.get('author',''),'problems':[],'sourceStatus':'not-fetched','visualReview':'pending'}
  problems=row['problems'];title=source_title(row['source'])
  if not title:problems.append('invalid-source-url')
  else:titlemap.setdefault(norm(title),[]).append((title,row))
  if not allowed(row['license'],row['author'],v.get('licenseUrl','')):problems.append('stored-license-incomplete')
  try:
   raw=read(v['id']+'.jpg');im=Image.open(io.BytesIO(raw));im.load();row['width'],row['height']=im.size
   if min(im.size)<1080 or max(im.size)<1920:problems.append('resolution')
   if (v.get('width'),v.get('height'))!=im.size:problems.append('dimension-metadata-mismatch')
   with Image.open(io.BytesIO(read(v['id']+'-thumb.jpg'))) as thumb:thumb.load()
   sig=hashlib.sha256(raw).hexdigest()
   if sig in hashes:problems.append('exact-duplicate:'+hashes[sig])
   hashes[sig]=v['id']
   sig=dhash(im)
   for other,code in near.get(e['id'],[]):
    if (sig^code).bit_count()<=6:problems.append('near-duplicate:'+other)
   near.setdefault(e['id'],[]).append((v['id'],sig))
  except Exception as ex:problems.append('image-error:'+str(ex)[:100])
  records.append(row)
limited=False;requests=0
def request(titles):
 global limited,requests
 time.sleep(1.2);requests+=1
 url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(action='query',titles='|'.join(titles),prop='imageinfo',iiprop='url|size|extmetadata',redirects=1,format='json'))
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/1.6.7 editorial source audit (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as res:
   b=res.read(16_000_001)
   if len(b)>16_000_000:raise ValueError('response limit')
   return json.loads(b)['query']
 except urllib.error.HTTPError as ex:
  if ex.code==429:limited=True;print('HTTP 429: stopping audit',flush=True)
  raise
def structured_request(ids):
 global limited,requests
 if limited or not ids:return {}
 time.sleep(1.2);requests+=1
 url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(action='wbgetentities',ids='|'.join(ids),props='claims',format='json'))
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/structured provenance audit (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as res:
   raw=res.read(8_000_001)
   if len(raw)>8_000_000:raise ValueError('structured response limit')
   return json.loads(raw).get('entities',{})
 except urllib.error.HTTPError as ex:
  if ex.code==429:limited=True
  raise
keys=list(titlemap)
if not a.offline:
 for offset in range(0,len(keys),10):
  if limited:break
  batch=keys[offset:offset+10]
  try:
   q=request([titlemap[k][0][0] for k in batch])
   pages={norm(p['title']):p for p in q['pages'].values()}
   aliases={norm(v['from']):norm(v['to']) for v in q.get('normalized',[])+q.get('redirects',[])}
   mids=['M'+str(p['pageid']) for p in pages.values() if isinstance(p.get('pageid'),int) and p['pageid']>0]
   try:entities=structured_request(mids)
   except Exception as ex:
    entities={};print('Structured audit unavailable',str(ex)[:120],flush=True)
   for key in batch:
    dest=key
    for _ in range(8):
     if dest not in aliases or aliases[dest]==dest:break
     dest=aliases[dest]
    page=pages.get(dest,{})
    i=(page.get('imageinfo') or [{}])[0]
    for title,row in titlemap[key]:
     if not i:row['sourceStatus']='file-metadata-unavailable';continue
     m=i.get('extmetadata',{});lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist');link=val(m,'LicenseUrl')
     if lic=='Attribution' and not link:link=row['source']
     desc=val(m,'ImageDescription')
     e=seed[row['personId']];names=[e['title'].split(' (')[0],e['name']]
     evidence=match_name(desc,names) or match_name(page.get('title',''),names)
     row.update(sourceStatus='name-in-source-metadata' if evidence else 'name-not-confirmed-in-metadata',sourceName=evidence,description=desc[:1200],sourceLicense=lic,sourceAuthor=author,sourceDate=val(m,'DateTimeOriginal') or val(m,'DateTime'))
     if not allowed(lic,author,link):row['problems'].append('source-license-not-confirmed')
     if lic!=row['license'] and not (re.fullmatch(r'CC0(?: 1\.0)?',lic,re.I) and re.fullmatch(r'CC0(?: 1\.0)?',row['license'],re.I)):row['problems'].append('source-license-changed')
     expected=canonical.get(row['personId'],{})
     qid=expected.get('qid')
     if expected.get('title')==e['title'] and isinstance(qid,str) and re.fullmatch(r'Q[1-9]\d*',qid):
      depicted=depicts_ids(entities.get('M'+str(page.get('pageid','')),{}))
      row['structuredSubjectQids']=sorted(depicted)
      if depicted=={qid}:
       row.update(structuredSourceConfirmed=True,sourceStatus='sole-structured-subject-confirmed' if not evidence else row['sourceStatus'])
      elif depicted and qid not in depicted:
       # P180 can be incomplete. Do not assert wrong identity, but hold the
       # record for review rather than silently accepting inconsistent evidence.
       row['problems'].append('structured-subject-conflict')
     restr=val(m,'Restrictions')
     if any(t.strip().casefold() not in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',restr)):row['problems'].append('source-restrictions:'+restr[:100])
  except Exception as ex:
   print('Source batch unavailable',str(ex)[:150],flush=True)
   for k in batch:
    for _,row in titlemap[k]:row['sourceStatus']='request-failed'
coverage=[]
for e in seed.values():
 rs=[r for r in records if r['personId']==e['id']]
 coverage.append({'id':e['id'],'name':e['name'],'country':e['country'],'screened':len(rs),'missingToFive':max(0,5-len(rs)),'sourceNameMatches':sum(r['sourceStatus'] in ('name-in-source-metadata','sole-structured-subject-confirmed') and not r['problems'] for r in rs),'flagged':sum(bool(r['problems']) for r in rs)})
report={'people':len(seed),'photos':len(records),'peopleAtFive':sum(x['screened']>=5 for x in coverage),'missingToFive':sum(x['missingToFive'] for x in coverage),'sourceStatus':dict(collections.Counter(r['sourceStatus'] for r in records)),'flaggedPhotos':sum(bool(r['problems']) for r in records),'requests':requests,'rateLimited':limited,'coverage':coverage,'records':records,'limitation':'Source name evidence is textual only; visual identity, context and publication suitability require editorial review.'}
(a.out/'audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
lines=['استوديو ميدان الخبر — تدقيق تغطية مكتبة الصور','عدد الشخصيات: '+str(report['people']),'صور الفحص الآلي: '+str(report['photos']),'المتبقي إلى خمس صور لكل شخصية: '+str(report['missingToFive']),'مطابقة اسم في بيانات المصدر ليست إثباتاً لهوية الشخص في الصورة.','']
for x in sorted(coverage,key=lambda x:(x['country']!='سورية',-x['missingToFive'],x['country'],x['id'])):
 lines.append(f"{x['name']} — {x['country']} | {x['screened']}/5 | المتبقي {x['missingToFive']} | اسم في المصدر {x['sourceNameMatches']} | ملاحظات {x['flagged']}")
(a.out/'coverage-ar.txt').write_text('\n'.join(lines)+'\n')
print({k:v for k,v in report.items() if k not in ('records','coverage')},flush=True)
