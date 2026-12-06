"""Preserve verified offline assets, then make one small, paced Commons request batch."""
import json, pathlib, urllib.request, urllib.parse, urllib.error, time, io, re, html, zipfile
from PIL import Image,ImageOps
root=pathlib.Path(__file__).resolve().parents[1]
assets=root/'app/src/main/assets';out=assets/'portraits';out.mkdir(exist_ok=True)
seed=json.loads((root/'catalog/seed.json').read_text())
selected=json.loads((root/'catalog/priority.json').read_text())
prev=root/'previous'
report=json.loads((prev/'catalog-report.json').read_text())
done=report['assets']
with zipfile.ZipFile(prev/'Midan-Studio-v1.4.0-unsigned.apk') as z:
 for e in done:
  for suffix in ('.jpg','-thumb.jpg'):
   p=e['id']+suffix;(out/p).write_bytes(z.read('assets/portraits/'+p))
agent='MidanStudio/1.4 (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
def get(url,limit=10_000_000):
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':agent}),timeout=20) as r:
   b=r.read(limit+1)
   if len(b)>limit:raise ValueError('size')
   return b
 except urllib.error.HTTPError as ex:
  if ex.code==429:
   print('Rate limited; Retry-After:',ex.headers.get('Retry-After','unspecified'),flush=True)
   raise
  raise
def norm(s):return s.replace('_',' ').strip().casefold()
def text(s):return re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]*>',' ',str(s)))).strip()
def val(m,k):return text(m.get(k,{}).get('value',''))
def save_img(img,path,size):
 img=img.copy();img.thumbnail((size,size),Image.Resampling.LANCZOS);img.save(path,'JPEG',quality=86,optimize=True)
try:
 url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(action='query',titles='|'.join('File:'+x for x in selected.values()),prop='imageinfo',iiprop='url|extmetadata',iiurlwidth=960,redirects=1,format='json'))
 result=json.loads(get(url,5_000_000))['query']
 bytitle={norm(p['title'].removeprefix('File:')):p for p in result['pages'].values()}
 for r in result.get('redirects',[]):bytitle[norm(r['from'].removeprefix('File:'))]=bytitle.get(norm(r['to'].removeprefix('File:')),{})
 for id,f in selected.items():
  if any(e['id']==id for e in done):continue
  p=bytitle.get(norm(f),{});i=(p.get('imageinfo') or [{}])[0];m=i.get('extmetadata',{})
  lic=val(m,'LicenseShortName');author=val(m,'Artist');licurl=val(m,'LicenseUrl')
  if not re.fullmatch(r'(?:CC BY(?:-SA)?(?: [0-9.]+)?|CC0|Public domain)',lic,re.I) or val(m,'Restrictions') or (lic.startswith('CC BY') and not(author and licurl)):
   print('No approved metadata',id,flush=True);continue
  u=i.get('thumburl',i.get('url',''))
  if not u.startswith('https://upload.wikimedia.org/') or not i.get('descriptionurl'):continue
  time.sleep(4)
  try:
   raw=get(u);im=Image.open(io.BytesIO(raw));im.load();im=ImageOps.exif_transpose(im).convert('RGB')
   save_img(im,out/(id+'.jpg'),1200);save_img(im,out/(id+'-thumb.jpg'),160)
   done.append(dict(id=id,asset=True,author=author,license=lic,licenseUrl=licurl,source=i['descriptionurl']))
   print('Added',id,flush=True)
  except urllib.error.HTTPError as ex:
   if ex.code==429:break
   print('Unavailable',id,str(ex)[:100],flush=True)
  except Exception as ex:print('Unavailable',id,str(ex)[:100],flush=True)
except Exception as ex:print('Priority batch stopped:',str(ex)[:180],flush=True)
catalog=json.dumps(done,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
p=assets/'index.html';s=p.read_text();marker='const bundledCatalog=[]; /* CI_CATALOG */'
assert marker in s
p.write_text(s.replace(marker,'const bundledCatalog='+catalog+'; /* CI_CATALOG */'))
report={'names':len(seed),'countries':len(set(x['country'] for x in seed)),'bundledPhotos':len(done),'countriesWithPhotos':len(set(e['country'] for e in seed if e['id'] in {d['id'] for d in done})),'assets':done}
(root/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print({k:v for k,v in report.items() if k!='assets'},flush=True)
