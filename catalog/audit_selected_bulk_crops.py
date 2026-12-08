"""Live source and byte verification for specifically reviewed native crops."""
import argparse, hashlib, html, json, pathlib, re, shutil, time, urllib.parse, urllib.request, urllib.error
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def norm(s):return re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]*>',' ',str(s)))).strip().casefold()
def metadata(source):
    u=urllib.parse.urlsplit(source)
    if u.scheme!='https' or u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:') or u.query or u.fragment:raise ValueError('invalid source')
    title=urllib.parse.unquote(u.path[len('/wiki/'):])
    url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(action='query',titles=title,prop='imageinfo',iiprop='extmetadata',redirects=1,format='json'))
    time.sleep(1.2)
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/reviewed-native-crop (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as r:
        raw=r.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError('response cap')
        page=next(iter(json.loads(raw)['query']['pages'].values()))
        if norm(page['title'].replace('_',' '))!=norm(title.replace('_',' ')):raise ValueError('source redirected to another title')
        return page['imageinfo'][0]['extmetadata']
def val(m,k):return html.unescape(re.sub(r'<[^>]*>',' ',str(m.get(k,{}).get('value','')))).strip()
def main():
    p=argparse.ArgumentParser();p.add_argument('--proposals',type=pathlib.Path,required=True);p.add_argument('--photos',type=pathlib.Path,required=True);p.add_argument('--out',type=pathlib.Path,required=True);a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    from solo_catalog import load_screen
    screen=load_screen()
    rows={r['id']:r for r in json.loads((a.proposals/'bulk-crop-report.json').read_text())['candidates']}
    selections=json.loads((ROOT/'catalog/bulk_crop_selection_184.json').read_text())['selected']
    results=[];limited=False
    for d in selections:
        ident=d['id'];r=rows.get(ident);result=dict(d,sourceMetadataPassed=False)
        results.append(result)
        try:
            if limited:raise ValueError('rate limit; held')
            assert r and r['intendedPersonId']==d['personId']
            assert all(r[k]==d[k] for k in ('originalId','source','license','originalSha256','sha256','thumbSha256','crop'))
            assert r['synthetic'] is False and r['derivative'] is True
            original=a.photos/(d['originalId']+'.jpg');full=a.proposals/(ident+'.jpg');thumb=a.proposals/(ident+'-thumb.jpg')
            assert sha(original)==d['originalSha256'] and sha(full)==d['sha256'] and sha(thumb)==d['thumbSha256'],'byte mismatch'
            with Image.open(original) as im:
                x0,y0,x1,y1=d['crop'];assert 0<=x0<x1<=im.width and 0<=y0<y1<=im.height
            with Image.open(full) as im:
                assert im.size==(x1-x0,y1-y0)==(r['width'],r['height'])
                assert min(im.size)>=1080 and max(im.size)>=1920 and not screen(im.convert('RGB'),'formal')
            with Image.open(thumb) as im:im.verify()
            m=metadata(d['source']);license=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist');desc=val(m,'ImageDescription');url=val(m,'LicenseUrl')
            assert norm(license)==norm(d['license']) or {norm(license),norm(d['license'])}=={'cc0','cc0 1.0'},'license changed'
            assert re.fullmatch(r'CC0(?: 1\.0)?|Public domain',license,re.I) or (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',license,re.I) and author and url),'modification rights unresolved'
            assert norm(d['captionPhrase']) in norm(desc),'reviewed subject attribution phrase changed'
            assert all(t.strip().casefold() in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',val(m,'Restrictions'))),'additional restrictions'
            for f in (full,thumb):shutil.copyfile(f,a.out/f.name)
            result.update(sourceMetadataPassed=True,editorialCompositionVerified=True,width=r['width'],height=r['height'],liveLicense=license,author=author or r['author'],licenseUrl=url or r.get('licenseUrl'),description=desc,sourceReview='Exact live caption and rights checked; full-size crop and source evidence reviewed',editorialIdentityConfirmed=False,derivative=True,synthetic=False)
        except urllib.error.HTTPError as ex:
            if ex.code==429:limited=True
            result['failure']='HTTP '+str(ex.code)
        except Exception as ex:result['failure']=str(ex)[:180] or 'validation failed'
        print(ident,result.get('failure','passed'),flush=True)
    (a.out/'verified.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    print('Reviewed bulk crops:',sum(r['sourceMetadataPassed'] for r in results),'of',len(results),flush=True)
if __name__=='__main__':main()
