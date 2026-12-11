"""Public institutional photos only. Exact source page, real dimensions, license, date and source retained."""
import json,pathlib,urllib.request,urllib.parse,urllib.error,time,re,html,io,hashlib,shutil
from source_backoff import fetch_json, SourceCooldown
from PIL import Image,ImageOps,ImageFilter,ImageStat
root=pathlib.Path(__file__).resolve().parents[1]
out=root/'institution-output';out.mkdir(exist_ok=True)
photos=out/'portraits';photos.mkdir(exist_ok=True)
registry=json.loads((root/'catalog/institution_sources.json').read_text())
agent='MidanStudio/1.6 (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
limited=False;seen=set();report=[];deadline=time.monotonic()+420
prior=root/'institution-previous'
prior_rows=json.loads((prior/'institution-catalog.json').read_text()) if (prior/'institution-catalog.json').is_file() else []
prior_by_id={r['id']:r for r in prior_rows}
assert len(prior_by_id)==len(prior_rows)
preserved=0
def get(url,cap,*,metadata=False):
 global limited
 if limited:raise ValueError('rate limit cooldown')
 time.sleep(1.2)
 req=urllib.request.Request(url,headers={'User-Agent':agent})
 try:
  with urllib.request.urlopen(req,timeout=20) as r:
   b=r.read(cap+1)
   if len(b)>cap:raise ValueError('size limit')
   return (b,r.headers) if metadata else b
 except urllib.error.HTTPError as ex:
  if ex.code==429 and not metadata:limited=True;print('HTTP 429; stopping; Retry-After',ex.headers.get('Retry-After'),flush=True)
  raise
def clean(s):return re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]*>',' ',str(s)))).strip()
def val(m,k):return clean(m.get(k,{}).get('value',''))
def norm(s):return clean(s.replace('_',' ')).casefold()
def url_for(s,host):
 if not isinstance(s,str):return ''
 u=urllib.parse.urlsplit(s)
 if u.hostname!=host or u.username or u.password or u.port not in (None,443) or u.scheme not in ('','http','https'):return ''
 return urllib.parse.urlunsplit(('https',host,u.path,u.query,''))
# Restore exact existing assets and retain identity and licensing metadata.
for row in registry:
 row['variants']=[];row['legacy']=[]
 old=prior_by_id.get(row['id'])
 if not old:continue
 if any(old.get(k)!=row.get(k) for k in ('name','country','category')):raise ValueError('baseline identity changed '+row['id'])
 for v in old.get('variants',[]):
  ident=v['id']
  if not re.fullmatch(re.escape(row['id'])+r'-v[0-9]+',ident):raise ValueError('invalid asset ID')
  for suffix in ('.jpg','-thumb.jpg'):
   source=prior/'portraits'/(ident+suffix);dest=photos/(ident+suffix)
   with Image.open(source) as im:im.verify()
   shutil.copyfile(source,dest)
   if hashlib.sha256(source.read_bytes()).digest()!=hashlib.sha256(dest.read_bytes()).digest():raise ValueError('baseline copy mismatch')
  with Image.open(photos/(ident+'.jpg')) as im:seen.add(hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest())
  v=dict(v);v['sha256']=hashlib.sha256((photos/(ident+'.jpg')).read_bytes()).hexdigest()
  v['thumbSha256']=hashlib.sha256((photos/(ident+'-thumb.jpg')).read_bytes()).hexdigest()
  row['variants'].append(v);preserved+=1
# Exact canonical metadata in bounded batches, not one round-trip per image.
def source_key(s):
 return norm(urllib.parse.unquote(urllib.parse.urlsplit(s).path).removeprefix('/wiki/').removeprefix('File:'))
pending=[]
for row in registry:
 known={source_key(v['source']) for v in row['variants']}
 for f in row.pop('files',[]):
  if norm(f) not in known:pending.append((row,f))
pages_by_name={}
for offset in range(0,len(pending),20):
 if limited:break
 batch=list(dict.fromkeys('File:'+f for _,f in pending[offset:offset+20]))
 url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(action='query',titles='|'.join(batch),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=2560,format='json',maxlag=5))
 try:
  result=fetch_json(lambda:get(url,10_000_000,metadata=True),deadline=deadline)
  for page in result.get('query',{}).get('pages',{}).values():pages_by_name[norm(page.get('title',''))]=page
 except SourceCooldown as ex:
  limited=True;print('Institution source cooldown',str(ex),flush=True)
 except Exception as ex:print('Institution metadata deferred',str(ex)[:160],flush=True)
for row,f in pending:
  if limited or time.monotonic()>=deadline:report.append({'id':row['id'],'file':f,'reason':'source pending'});continue
  try:
   p=pages_by_name.get(norm('File:'+f))
   if not p or norm(p.get('title',''))!=norm('File:'+f):raise ValueError('source metadata unavailable or title mismatch')
   i=p['imageinfo'][0];m=i['extmetadata']
   lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist');licurl=val(m,'LicenseUrl');restr=val(m,'Restrictions');date=val(m,'DateTimeOriginal') or val(m,'DateTime')
   public=bool(re.fullmatch(r'CC0(?: 1.0)?|Public domain',lic,re.I))
   if restr or not(public or re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I)) or (not public and not(author and licurl)):raise ValueError('license or restrictions: '+lic)
   if min(i.get('width',0),i.get('height',0))<1080 or max(i.get('width',0),i.get('height',0))<1920:raise ValueError('original resolution below standard')
   urls=list(dict.fromkeys(x for x in [url_for(i.get('thumburl'),'upload.wikimedia.org'),url_for(i.get('url'),'upload.wikimedia.org')] if x))
   im=None
   for url in urls:
    if limited:break
    try:
     img=Image.open(io.BytesIO(get(url,30_000_000)))
     if img.width*img.height>60_000_000:raise ValueError('pixel count')
     img=ImageOps.exif_transpose(img).convert('RGB');img.thumbnail((3200,3200),Image.Resampling.LANCZOS)
     if min(img.size)<1080 or max(img.size)<1920:raise ValueError('resolution')
     gray=img.convert('L');gray.thumbnail((1000,1000));edges=gray.filter(ImageFilter.FIND_EDGES).crop((4,4,gray.width-4,gray.height-4))
     if ImageStat.Stat(edges).var[0]<35:raise ValueError('insufficient sharpness')
     im=img;break
    except Exception as ex:
     if limited:raise
     last=ex
   if im is None:raise ValueError('no eligible image: '+str(locals().get('last','missing URL')))
   sig=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
   if sig in seen:raise ValueError('duplicate')
   seen.add(sig);ident=row['id']+'-v'+str(len(row['variants'])+1)
   src=url_for(i.get('descriptionurl'),'commons.wikimedia.org') or 'https://commons.wikimedia.org/wiki/'+urllib.parse.quote(p['title'].replace(' ','_'),safe=':')
   im.save(photos/(ident+'.jpg'),'JPEG',quality=92,optimize=True)
   thumb=im.copy();thumb.thumbnail((320,320));thumb.save(photos/(ident+'-thumb.jpg'),'JPEG',quality=88,optimize=True)
   row['variants'].append(dict(id=ident,asset=True,width=im.width,height=im.height,kind='general',author=author,license=lic,licenseUrl=licurl,source=src,date=date[:120],sourceEvidence='exact-source-title',illustrativeOnly=bool(row.get('illustrativeOnly')),historicalOnly=bool(row.get('historicalOnly')),reviewRequired=True,quality='auto-screened',sha256=hashlib.sha256((photos/(ident+'.jpg')).read_bytes()).hexdigest(),thumbSha256=hashlib.sha256((photos/(ident+'-thumb.jpg')).read_bytes()).hexdigest()))
   print('Accepted',ident,im.size,flush=True)
  except Exception as ex:
   report.append({'id':row['id'],'file':f,'reason':str(ex)[:220]});print('Rejected',row['id'],str(ex)[:180],flush=True)
(out/'institution-catalog.json').write_text(json.dumps(registry,ensure_ascii=False,indent=2))
summary={'preserved':preserved,'newPhotos':sum(len(x['variants']) for x in registry)-preserved,'entries':len(registry),'photos':sum(len(x['variants']) for x in registry),'covered':sum(bool(x['variants']) for x in registry),'rateLimited':limited,'rejected':report}
(out/'institution-report.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
print(summary,flush=True)
