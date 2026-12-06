"""Resolve exact politician identities via Wikidata P18; download openly licensed Commons portraits."""
import json, pathlib, urllib.request, urllib.parse, time, io, re, html, zipfile, urllib.error, unicodedata

from PIL import Image, ImageOps
root=pathlib.Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets'
out=assets/'portraits';out.mkdir(exist_ok=True)
seed=json.loads((root/'catalog/seed.json').read_text())
agent='MidanStudio/1.4.4 (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
prev=root/'previous'
previous=json.loads((prev/'catalog-report.json').read_text())
done=list(previous['assets'])
with zipfile.ZipFile(prev/'Midan-Studio-v1.4.3-unsigned.apk') as z:
 for e in done:
  for suffix in ('.jpg','-thumb.jpg'):
   n=e['id']+suffix;(out/n).write_bytes(z.read('assets/portraits/'+n))
existing={x['id'] for x in done}
priority=['سورية','قطر','الولايات المتحدة','سويسرا','ألمانيا','السعودية','الإمارات','الأردن','فرنسا','روسيا','الصين']
missing=sorted([e for e in seed if e['id'] not in existing],key=lambda e:priority.index(e['country']) if e['country'] in priority else len(priority))
limited=False
def get(url,limit=12_000_000,tries=1):
 global limited
 if limited:raise ValueError('rate limit cooldown')
 for attempt in range(tries):
  try:
   with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':agent}),timeout=16) as r:
    b=r.read(limit+1)
    if len(b)>limit: raise ValueError('size')
    return b
  except urllib.error.HTTPError as ex:
   if ex.code==429:
    limited=True
    print('Rate limit; stopping requests; Retry-After:',ex.headers.get('Retry-After','unspecified'),flush=True)
   raise
  except Exception:
   if attempt+1==tries: raise
   time.sleep(2+attempt)
def api(host,params):
 return json.loads(get('https://'+host+'/w/api.php?'+urllib.parse.urlencode(dict(params,format='json')),tries=2))
def batches(a,n=25):
 for i in range(0,len(a),n):yield a[i:i+n]
def norm(s):return re.sub(r'\s+',' ',unicodedata.normalize('NFC',s).replace('_',' ')).strip().casefold()
def text(s):return re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]*>',' ',str(s)))).strip()
def val(m,k):return text(m.get(k,{}).get('value',''))
def save_img(img,path,size):
 img=img.copy();img.thumbnail((size,size),Image.Resampling.LANCZOS)
 img.save(path,'JPEG',quality=86,optimize=True)
items={}; titles={}
for batch in batches(missing):
 try:
  result=api('en.wikipedia.org',{'action':'query','titles':'|'.join(e['title'] for e in batch),'prop':'pageprops','ppprop':'wikibase_item','redirects':1})['query']
  links={norm(p['title']):p.get('pageprops',{}).get('wikibase_item') for p in result['pages'].values()}
  for r in result.get('redirects',[]):links[norm(r['from'])]=links.get(norm(r['to']))
  for r in result.get('normalized',[]):links[norm(r['from'])]=links.get(norm(r['to']))
  for e in batch:
   q=links.get(norm(e['title']))
   if q and re.fullmatch(r'Q\d+',q): titles[e['id']]=q
 except Exception as ex:
  print('Wikipedia batch unavailable:',str(ex)[:180],flush=True)
 if limited:break
for batch in batches(list(dict.fromkeys(titles.values()))):
 if limited:break
 try:
  entities=api('www.wikidata.org',{'action':'wbgetentities','ids':'|'.join(batch),'props':'claims'})['entities']
  for q,e in entities.items():
   claims=e.get('claims',{})
   def vals(p):return [r.get('mainsnak',{}).get('datavalue',{}).get('value') for r in claims.get(p,[]) if r.get('rank')!='deprecated']
   if not any(isinstance(v,dict) and v.get('id')=='Q5' for v in vals('P31')):continue
   fs=list(dict.fromkeys(v for v in vals('P18') if isinstance(v,str) and v))
   if fs:items[q]=fs
 except Exception as ex:print('Wikidata batch unavailable:',str(ex)[:180],flush=True)
meta={}; diagnostics={}; rejected={}
def https_url(value,host):
 if not isinstance(value,str):return ''
 u=urllib.parse.urlsplit(value.strip())
 if u.hostname!=host or u.username or u.password or u.port not in (None,443) or u.scheme not in ('','http','https'):return ''
 if not u.path.startswith('/'):return ''
 return urllib.parse.urlunsplit(('https',host,u.path,u.query,''))
def accept(f,i,canonical):
 m=i.get('extmetadata',{})
 lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist');licurl=val(m,'LicenseUrl');restrictions=val(m,'Restrictions')
 src=https_url(i.get('descriptionurl',''),'commons.wikimedia.org')
 if not src and canonical.startswith('File:'):
  src='https://commons.wikimedia.org/wiki/'+urllib.parse.quote(canonical.replace(' ','_'),safe=':')
 tokens=[s.strip().casefold() for s in re.split(r'[,;|]',restrictions) if s.strip()]
 if any(s not in ('personality','personality rights','personality-rights','restriction-personality') for s in tokens):
  rejected[f]='restrictions:'+restrictions;return
 free_cc=bool(re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I))
 public=bool(re.fullmatch(r'(?:CC0(?: 1.0)?|Public domain)',lic,re.I))
 open_licenses={'Attribution','GODL-India','OGL 3','OGL-om 1.0','European Parliament'}
 if not(free_cc or public or lic in open_licenses):
  rejected[f]='license:'+lic;return
 if not public and not author:rejected[f]='missing author';return
 if lic=='Attribution' and not licurl:licurl=src
 if not public and not licurl:rejected[f]='missing license URL';return
 urls=list(dict.fromkeys(u for u in (https_url(i.get('thumburl'),'upload.wikimedia.org'),https_url(i.get('url'),'upload.wikimedia.org')) if u))
 if not urls or not src:
  rejected[f]='missing image URL: thumb='+str(i.get('thumburl',''))[:160]+' original='+str(i.get('url',''))[:160]+' source='+str(i.get('descriptionurl',''))[:160];return
 meta[f]={'urls':urls,'author':author,'license':lic,'licenseUrl':licurl,'source':src,'restrictions':restrictions}
def query_files(files):
 result=api('commons.wikimedia.org',{'action':'query','titles':'|'.join('File:'+f for f in files),'prop':'imageinfo','iiprop':'url|extmetadata','iiurlwidth':960,'redirects':1})['query']
 bytitle={norm(p['title']):p for p in result['pages'].values()}
 aliases={norm(r['from']):norm(r['to']) for r in result.get('normalized',[])+result.get('redirects',[])}
 for f in files:
  name=norm('File:'+f)
  for _ in range(8):
   if name not in aliases or aliases[name]==name:break
   name=aliases[name]
  p=bytitle.get(name,{})
  if not p and len(files)==1:p=next(iter(result['pages'].values()),{})
  i=(p.get('imageinfo') or [{}])[0]
  if i:accept(f,i,p.get('title',''))
  else:rejected[f]='no imageinfo: '+str(p.get('title','unmatched'))[:180]
for batch in batches(list(dict.fromkeys(f for fs in items.values() for f in fs)),10):
 if limited:break
 try:query_files(batch)
 except Exception as ex:print('Commons batch unavailable:',str(ex)[:180],flush=True)
# Small direct-lookup fallback, prioritised by country; no repeat on rate limit.
fallback=0
for e in missing:
 if limited or fallback>=12:break
 fs=items.get(titles.get(e['id']),[])
 if any(f in meta for f in fs):continue
 for f in fs:
  if limited or fallback>=12:break
  if not rejected.get(f,'no imageinfo').startswith(('no imageinfo','missing image URL')):continue
  fallback+=1;time.sleep(3)
  try:query_files([f])
  except Exception as ex:print('Direct metadata unavailable:',e['id'],str(ex)[:140],flush=True)
  if f in meta:break
def one(e):
 q=titles.get(e['id']);fs=items.get(q,[]);m=next((meta[f] for f in fs if f in meta),None)
 if not m:
  diagnostics[e['id']]='no matching page' if not q else 'no P18' if not fs else '; '.join(rejected.get(f,'no imageinfo or missing URL') for f in fs)
  print('Missing',e['id'],diagnostics[e['id']][:200],flush=True);return None
 try:
  time.sleep(5)
  last=None;im=None
  for url in m['urls']:
   if limited:break
   try:
    raw=get(url,25_000_000);im=Image.open(io.BytesIO(raw))
    if im.width*im.height>60_000_000:raise ValueError('image dimensions')
    im.load();im=ImageOps.exif_transpose(im).convert('RGB');break
   except Exception as ex:
    last=ex;im=None
    if not limited:time.sleep(3)
  if im is None:raise last or ValueError('rate limit')
  save_img(im,out/(e['id']+'.jpg'),1200);save_img(im,out/(e['id']+'-thumb.jpg'),160)
  return dict(id=e['id'],asset=True,qid=q,**{k:v for k,v in m.items() if k!='urls'})
 except Exception as ex:diagnostics[e['id']]=str(ex)[:300];print('Photo unavailable:',e['id'],str(ex)[:100],flush=True);return None
added=0
for e in missing:
 if limited:break
 r=one(e)
 if r:
  done.append(r);added+=1
  print('Added',e['id'],e['country'],flush=True)
catalog=json.dumps(done,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s
p.write_text(s.replace(marker,'const bundledCatalog='+catalog+'; /* CI_CATALOG */'))
report={'missing':[dict(id=e['id'],name=e['name'],country=e['country'],reason=diagnostics.get(e['id'],'rate limit or pending' if limited else 'no approved image or retrieval failed')) for e in seed if e['id'] not in {d['id'] for d in done}],'names':len(seed),'countries':len(set(x['country'] for x in seed)),'bundledPhotos':len(done),'countriesWithPhotos':len(set(e['country'] for e in seed if e['id'] in {d['id'] for d in done})),'assets':done}
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k not in ('assets','missing')},flush=True)
