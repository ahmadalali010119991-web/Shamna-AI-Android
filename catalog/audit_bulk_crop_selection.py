"""Verify exact human-reviewed bulk crop proposals against stored originals and live rights.
No facial identity recognition and no automatic approval of unlisted crop regions.
"""
import argparse,hashlib,html,json,pathlib,re,shutil,time,urllib.parse,urllib.request,urllib.error
from PIL import Image,ImageOps,ImageChops,ImageStat
from solo_catalog import load_screen
ROOT=pathlib.Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def val(m,k):return re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]*>',' ',str(m.get(k,{}).get('value',''))))).strip()
def norm(s):return re.sub(r'\s+',' ',s.replace('_',' ')).strip().casefold()
def license_key(s):
    return 'cc0' if re.fullmatch(r'CC0(?: 1\.0)?',s,re.I) else s.casefold()
def lookup(source):
    u=urllib.parse.urlsplit(source)
    if u.scheme!='https' or u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:') or u.query or u.fragment or u.username or u.password:raise ValueError('unsupported source')
    title=urllib.parse.unquote(u.path[len('/wiki/'):])
    url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(action='query',titles=title,prop='imageinfo',iiprop='url|size|extmetadata',redirects=1,format='json'))
    time.sleep(1.2)
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/bulk-crop-source-audit (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as res:
        raw=res.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError('metadata too large')
        q=json.loads(raw)
    page=next(iter(q['query']['pages'].values()))
    return page,page['imageinfo'][0]
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    p.add_argument('--crops',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    catalog=json.loads(a.catalog.read_text())
    candidates={x['id']:x for x in json.loads((a.crops/'bulk-crop-report.json').read_text())['candidates']}
    originals={v['id']:(g['id'],v) for g in catalog['groups'] for v in g['variants']+g['legacy']}
    approvals=json.loads((ROOT/'catalog/bulk_crop_editorial_184.json').read_text())['approved']
    screen=load_screen();results=[];limited=False
    for d in approvals:
        row=dict(d,sourceMetadataPassed=False,galleryApproved=False,editorialIdentityConfirmed=False)
        results.append(row)
        try:
            c=candidates[d['id']]
            for k in ('id','originalId','source','license','originalSha256','sha256','thumbSha256','crop'):
                if c.get(k)!=d[k]:raise ValueError('candidate metadata differs: '+k)
            gid,original=originals[d['originalId']]
            if gid!=d['personId'] or gid!=c['intendedPersonId'] or original.get('quarantined') or original.get('source')!=d['source'] or original.get('license')!=d['license']:raise ValueError('source assignment mismatch')
            orig=a.photos/(d['originalId']+'.jpg');full=a.crops/(d['id']+'.jpg');thumb=a.crops/(d['id']+'-thumb.jpg')
            for file,k in ((orig,'originalSha256'),(full,'sha256'),(thumb,'thumbSha256')):
                if sha(file)!=d[k]:raise ValueError('exact digest mismatch: '+k)
            with Image.open(orig) as im,Image.open(full) as f:
                im=ImageOps.exif_transpose(im).convert('RGB');f=f.convert('RGB')
                x0,y0,x1,y1=d['crop']
                if not(0<=x0<x1<=im.width and 0<=y0<y1<=im.height):raise ValueError('crop outside original')
                if f.size!=(x1-x0,y1-y0) or min(f.size)<1080 or max(f.size)<1920:raise ValueError('native crop dimensions')
                if max(ImageStat.Stat(ImageChops.difference(im.crop(tuple(d['crop'])),f)).mean)>6:raise ValueError('crop pixel comparison failed')
                if screen(f,'formal'):raise ValueError('crop did not pass solo screen')
                row.update(width=f.width,height=f.height)
            with Image.open(thumb) as t:t.verify()
            if limited:raise ValueError('source audit rate limit')
            page,i=lookup(d['source']);m=i['extmetadata']
            lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist');link=val(m,'LicenseUrl');description=val(m,'ImageDescription')
            if license_key(lic)!=license_key(d['license']):raise ValueError('live license changed')
            public=bool(re.fullmatch(r'CC0(?: 1\.0)?|Public domain',lic,re.I))
            if not(public or (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) and author and link)):raise ValueError('modification rights not confirmed')
            if any(t.strip().casefold() not in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',val(m,'Restrictions'))):raise ValueError('additional source restrictions')
            if norm(d['requiredCaption']) not in norm(description):raise ValueError('live caption does not confirm reviewed source evidence')
            row.update(status='source and crop audit passed',sourceMetadataPassed=True,editorialCompositionVerified=True,liveLicense=lic,liveAuthor=author or original.get('author',''),licenseUrl=link,liveDescription=description[:1800],sourceTitle=page['title'],restrictions=val(m,'Restrictions'))
            for file in (full,thumb):shutil.copyfile(file,a.out/file.name)
        except urllib.error.HTTPError as ex:
            if ex.code==429:limited=True
            row['status']='HTTP '+str(ex.code)
        except Exception as ex:row['status']=str(ex)[:180]
        print(d['id'],row['status'],flush=True)
    (a.out/'bulk-crop-source-audit.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    print('Bulk reviewed crop audit:',sum(r['sourceMetadataPassed'] for r in results),'of',len(results),'passed',flush=True)
if __name__=='__main__':main()
