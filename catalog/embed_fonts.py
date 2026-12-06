import pathlib,base64,shutil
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
p=a/'index.html';s=p.read_text();assert '/* BUNDLED_FONTS */' in s
p.write_text(s.replace('/* BUNDLED_FONTS */','\n'.join(css)))
print('Embedded six local font weights; retained package licenses')
