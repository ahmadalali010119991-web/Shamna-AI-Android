"""Verify the six composition-passed crops against live source metadata.
A named source does not establish the identity of the person isolated by cropping.
Keep derivatives pending, separate from the selectable gallery.
"""
import argparse,collections,hashlib,html,json,pathlib,re,shutil,time,urllib.parse,urllib.request,urllib.error
from PIL import Image
from depicts_evidence import depicts_ids
from solo_catalog import load_screen,rescreen
ROOT=pathlib.Path(__file__).resolve().parents[1]
def normalize(s):
    return re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]*>',' ',str(s))).replace('_',' ').replace('-',' ')).strip().casefold()
def exact_name(s,n):
    n=normalize(n)
    return len(n)>=5 and bool(re.search(r'(?<!\w)'+re.escape(n)+r'(?!\w)',normalize(s)))
def api(**params):
    url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(format='json',**params))
    time.sleep(1.2)
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/crop-source-audit (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as r:
        raw=r.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError('response limit')
        return json.loads(raw)
def value(m,k):
    return html.unescape(re.sub(r'<[^>]*>',' ',str(m.get(k,{}).get('value','')))).strip()
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    p.add_argument('--crops',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    p.add_argument('--ledger',type=pathlib.Path,default=ROOT/'catalog/solo_crop_editorial_172.json')
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    data=json.loads(a.catalog.read_text())
    ledger=json.loads(a.ledger.read_text())
    candidates=json.loads((a.crops/'crop-review.json').read_text())['candidates']
    seed={e['id']:e for e in json.loads((ROOT/'catalog/seed.json').read_text())}
    all_photos={v['id']:(g['id'],v) for g in data['groups'] for v in g['variants']+g['legacy']}
    data=rescreen(data,a.photos,load_screen())
    (a.out/'catalog-report.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
    results=[];limited=False
    for v in candidates:
        ident=v['originalId']
        if ident not in ledger['compositionPass']:continue
        row=dict(v,sourceCheck='pending',galleryApproved=False)
        results.append(row)
        try:
            gid,original=all_photos[ident]
            assert gid==v['personId'] and not original.get('quarantined'),'original unavailable or quarantined'
            assert v['source']==original['source'] and v['license']==original['license'],'source mismatch'
            assert hashlib.sha256((a.photos/(ident+'.jpg')).read_bytes()).hexdigest()==v['originalSha256'],'original hash mismatch'
            with Image.open(a.crops/(v['id']+'.jpg')) as im:
                assert im.size==(v['width'],v['height']) and min(im.size)>=1080 and max(im.size)>=1920,'crop resolution mismatch'
                assert not load_screen()(im.convert('RGB')),'crop failed solo screen'
            u=urllib.parse.urlsplit(v['source'])
            assert u.scheme=='https' and u.hostname=='commons.wikimedia.org' and u.path.startswith('/wiki/File:'),'source URL'
            if limited:row['sourceCheck']='rate-limited';continue
            q=api(action='query',titles=urllib.parse.unquote(u.path[len('/wiki/'):]),prop='imageinfo',iiprop='url|extmetadata',redirects=1)
            page=next(iter(q['query']['pages'].values()))
            m=page['imageinfo'][0]['extmetadata']
            lic=value(m,'LicenseShortName');author=value(m,'Attribution') or value(m,'Artist')
            restrictions=value(m,'Restrictions');desc=value(m,'ImageDescription')
            public=bool(re.fullmatch(r'CC0(?: 1.0)?|Public domain',lic,re.I))
            # Only unambiguous modification-permitting licenses enter the review pool.
            allowed=public or bool(re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) and author and value(m,'LicenseUrl'))
            row.update(liveLicense=lic,liveAuthor=author,liveDescription=desc[:1800],sourceTitle=page['title'])
            assert allowed and lic==v['license'],'live license does not confirm permission to modify'
            assert all(t.strip().casefold() in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',restrictions)),'additional source restrictions'
            e=seed[gid];names=[e['title'].split(' (')[0],e['name']]
            canon=data.get('canonicalPeople',{}).get(gid,{})
            names.extend(canon.get('labels',[]))
            named=any(exact_name(page['title']+' '+desc,n) for n in names)
            qid=canon.get('qid')
            depicted=[]
            if qid and page.get('pageid'):
                mid='M'+str(page['pageid'])
                depicted=sorted(depicts_ids(api(action='wbgetentities',ids=mid,props='claims').get('entities',{}).get(mid,{})))
            row.update(nameInSource=named,sourceDepicts=depicted,expectedQid=qid)
            row['sourceCheck']='license and source name confirmed; cropped subject still requires editorial confirmation' if named or (qid and qid in depicted) else 'license confirmed; person attribution unresolved'
            for suf in ('.jpg','-thumb.jpg'):
                shutil.copyfile(a.crops/(v['id']+suf),a.out/(v['id']+suf))
        except urllib.error.HTTPError as ex:
            if ex.code==429:limited=True
            row['sourceCheck']='HTTP '+str(ex.code)
        except Exception as ex:row['sourceCheck']='unresolved: '+str(ex)[:180]
    assert len(results)==len(ledger['compositionPass'])
    (a.out/'crop-source-review.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    print('Strict baseline',data['newPhotos'],'missing',740-data['newPhotos'],'visual exclusions',data['soloAudit']['reasons'],flush=True)
    print('Crop checks',dict(collections.Counter(v['sourceCheck'] for v in results)),flush=True)
    for v in results:print(v['originalId'],v['sourceCheck'],flush=True)
if __name__=='__main__':main()
