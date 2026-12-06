"""Recover visually reviewed single-person original portraits rejected by the face detector.
No inference of identity from a face. Exact source, stored bytes and live license are checked.
"""
import argparse,collections,hashlib,json,pathlib,re,shutil,time,urllib.parse,urllib.request
from PIL import Image
from depicts_evidence import depicts_ids
ROOT=pathlib.Path(__file__).resolve().parents[1]
# These exact originals were reviewed on the excluded contact sheet, not regenerated.
RECOVERY={
'p028-v1':('Jafar_Hassan_Official_Portrait.jpg',['Jafar Hassan']),
'p074-v1':('January_2025_Official_Vice_Presidential_Portrait_of_JD_Vance.jpg',['JD Vance','J. D. Vance']),
'p092-v3':('Prime_Minister_Sir_Keir_Starmer_Official_Portrait.jpg',['Keir Starmer']),
}
FOLLOWUP={
'p009-v1':['Emir of Qatar','Tamim bin Hamad Al Thani'],
'p055-v3':['رشاد محمد علي العليمي','Rashad al-Alimi','Rashad Mohammed al-Alimi'],
'p074-v5':['J. D. Vance','JD Vance'],
'p114-v1':['Volodymyr Zelensky','Volodymyr Zelenskyy'],
}
def norm(s):
    return re.sub(r'[^\w]+',' ',str(s).replace('_',' ').casefold()).strip()
def request(**params):
    url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(format='json',**params))
    time.sleep(1.2)
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/official-portrait-recovery (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as r:
        return json.loads(r.read(8_000_001))
def main():
    p=argparse.ArgumentParser();p.add_argument('--catalog',type=pathlib.Path,required=True);p.add_argument('--photos',type=pathlib.Path,required=True);p.add_argument('--out',type=pathlib.Path,required=True);a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    data=json.loads(a.catalog.read_text())
    byid={v['id']:(g,v) for g in data['groups'] for v in g['variants']+g['legacy']}
    records=[];page_map={}
    for ident in [*RECOVERY,*FOLLOWUP]:
        g,v=byid[ident]
        url=urllib.parse.urlsplit(v['source'])
        assert url.scheme=='https' and url.hostname=='commons.wikimedia.org' and url.path.startswith('/wiki/File:')
        title=urllib.parse.unquote(url.path[len('/wiki/File:'):])
        if ident in RECOVERY:assert title==RECOVERY[ident][0] and not v.get('quarantined')
        page_map[ident]=title
    q=request(action='query',titles='|'.join('File:'+x for x in page_map.values()),prop='imageinfo',iiprop='url|extmetadata',redirects=1)['query']
    pages={norm(p['title']):p for p in q['pages'].values()}
    ids=['M'+str(p['pageid']) for p in pages.values() if 'pageid' in p]
    entities=request(action='wbgetentities',ids='|'.join(ids),props='claims').get('entities',{}) if ids else {}
    for ident,title in page_map.items():
        g,v=byid[ident]
        row=dict(photoId=ident,personId=g['id'],source=v['source'],compositionReview='single person on contact sheet' if ident in RECOVERY else 'prior composition review',sourceMetadataPassed=False,editorialIdentityConfirmed=False,galleryApproved=False)
        records.append(row)
        try:
            page=pages[norm('File:'+title)]
            m=page['imageinfo'][0]['extmetadata']
            def val(k):return str(m.get(k,{}).get('value',''))
            license=val('LicenseShortName')
            author=val('Attribution') or val('Artist')
            restrictions=val('Restrictions')
            assert license==v['license'],'license changed'
            assert re.fullmatch(r'CC0(?: 1.0)?|Public domain',license,re.I) or (author and val('LicenseUrl') and (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',license,re.I) or license in ('OGL 3','OGL-om 1.0','GODL-India','European Parliament','Attribution'))),'license not confirmed'
            assert all(t.strip().casefold() in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',restrictions)),'additional restrictions'
            qid=data.get('canonicalPeople',{}).get(g['id'],{}).get('qid')
            depicted=depicts_ids(entities.get('M'+str(page['pageid']),{}))
            names=RECOVERY[ident][1] if ident in RECOVERY else FOLLOWUP[ident]
            title_text=' '+norm(page['title'])+' '
            named=any(' '+norm(n)+' ' in title_text for n in names)
            structured=bool(qid and qid in depicted)
            # A role-only reference is not sufficient without structured attribution.
            if ident=='p009-v1' and not structured:named=False
            row.update(liveLicense=license,liveAuthor=author,expectedQid=qid,depicts=sorted(depicted),nameInFileTitle=named,structuredAttribution=structured)
            assert named or structured,'source attribution remains unresolved'
            if ident in RECOVERY:
                raw=a.photos/(ident+'.jpg')
                with Image.open(raw) as im:
                    im.load();assert im.size==(v['width'],v['height']) and min(im.size)>=1080 and max(im.size)>=1920
                row.update(sha256=hashlib.sha256(raw.read_bytes()).hexdigest(),width=v['width'],height=v['height'],recoveryCandidate=True)
                for suffix in ('.jpg','-thumb.jpg'):
                    shutil.copyfile(a.photos/(ident+suffix),a.out/(ident+suffix))
            row['sourceMetadataPassed']=True
            row['status']='source-linked candidate; no facial identity verification'
        except Exception as ex:row['status']='unresolved: '+str(ex)[:180]
    (a.out/'recovery-source-review.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
    print('Recovered original portrait candidates:',sum(x.get('recoveryCandidate',False) and x['sourceMetadataPassed'] for x in records),'of 3')
    print('Resolved previous metadata gaps:',sum(x['sourceMetadataPassed'] for x in records if x['photoId'] in FOLLOWUP),'of 4')
    for x in records:print(x['photoId'],x['status'],flush=True)
if __name__=='__main__':main()
