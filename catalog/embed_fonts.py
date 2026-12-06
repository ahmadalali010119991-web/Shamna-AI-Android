import pathlib,base64,shutil,hashlib,urllib.request
root=pathlib.Path(__file__).resolve().parents[1];a=root/'app/src/main/assets'
families=[('Midan Vazir','Vazirmatn','fonts-vazirmatn'),('Midan Noto','NotoSansArabic','fonts-noto-core'),('Midan Amiri','Amiri','fonts-hosny-amiri')]
css=[];lic=a/'font-licenses';lic.mkdir(exist_ok=True)
for fam,stem,pkg in families:
 for wt,label in [(400,'Regular'),(700,'Bold')]:
  f=next(pathlib.Path('/usr/share/fonts').rglob(stem+'-'+label+'.ttf'),None)
  assert f and f.is_file(),(stem,label)
  content=base64.b64encode(f.read_bytes()).decode('ascii')
  css.append(f'@font-face{{font-family:"{fam}";font-weight:{wt};font-style:normal;font-display:block;src:url(data:font/ttf;base64,{content}) format("truetype")}}')
 shutil.copyfile(pathlib.Path('/usr/share/doc')/pkg/'copyright',lic/(pkg+'.txt'))
# Cairo is OFL-licensed; pin Google Fonts revision and verify exact Git blob IDs.
revision='4662aa00aa3cbe69de11428b65ead922c2ab9683'
def cairo_asset(name,expected):
 url='https://raw.githubusercontent.com/google/fonts/'+revision+'/ofl/cairo/'+name
 with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/font-build'}),timeout=30) as r:
  data=r.read(2_000_001)
 assert len(data)<=2_000_000
 assert hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==expected,'Cairo asset checksum mismatch'
 return data
font=cairo_asset('Cairo%5Bslnt%2Cwght%5D.ttf','25641b1c828857698457bcd9f5a102616b4e8033')
license_text=cairo_asset('OFL.txt','f6e87d489b3f459dde4e0f457fdd63e1f39bfe67')
assert b'SIL OPEN FONT LICENSE' in license_text.upper()
(lic/'Cairo-OFL.txt').write_bytes(license_text)
(lic/'Cairo-source.txt').write_text('https://github.com/google/fonts/tree/'+revision+'/ofl/cairo\n')
encoded=base64.b64encode(font).decode('ascii')
css.append(f'@font-face{{font-family:"Midan Cairo";font-weight:200 1000;font-style:normal;font-display:block;src:url(data:font/ttf;base64,{encoded}) format("truetype")}}')
p=a/'index.html';s=p.read_text();assert '/* BUNDLED_FONTS */' in s
p.write_text(s.replace('/* BUNDLED_FONTS */','\n'.join(css)))
print('Embedded six static weights and Cairo variable font; retained all licenses')
