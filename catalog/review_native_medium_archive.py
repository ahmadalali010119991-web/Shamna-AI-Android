"""Independent native medium-resolution archive review; never modify strict catalog.
No upscaling, synthetic images, identity inference, or automatic gallery promotion.
"""
import collections,hashlib,html,json,pathlib,re,time,urllib.parse,urllib.request,urllib.error
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen,VISUAL_MULTI,VISUAL_UNCERTAIN,SOURCE_EXCLUDED
from reacquire_archive_originals import helpers
from depicts_evidence import exact_depiction
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'native-medium-review';OUT.mkdir(exist_ok=True)
BLOCKED=set(VISUAL_MULTI+VISUAL_UNCERTAIN)|set(SOURCE_EXCLUDED)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def get(**kw):
    url='https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(dict(format='json',**kw))
    time.sleep(1.2)
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'MidanStudio/native-medium-review (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=20) as r:
        raw=r.read(8_000_001)
        if len(raw)>8_000_000:raise ValueError('response limit')
        return json.loads(raw)
def source_key(s):
    return urllib.parse.unquote(s or '').replace(' ','_')
def main():
    report=json.loads((ROOT/'previous/catalog-report.json').read_text())
    seed={x['id']:x for x in json.loads((ROOT/'catalog/seed.json').read_text())}
    h=helpers();norm=h['norm'];val=h['val'];screen=load_screen()
    stats=collections.Counter();records=[];pending=[];used=set()
    active_sources={source_key(v.get('source')) for g in report['groups'] for v in g['variants']}
    active_digests=set()
    for g in report['groups']:
        for v in g['variants']:
            p=ROOT/'previous/portraits'/(v['id']+'.jpg')
            if p.is_file():active_digests.add(sha(p))
    for g in sorted(report['groups'],key=lambda x:(seed[x['id']]['country']!='سورية',len(x['variants']))):
        if len(g['variants'])>=5:continue
        for v in g['legacy']:
            if v['id'] in BLOCKED or any(v.get(k) for k in ('soloExcluded','reviewDecision','quarantined')):continue
            w,ht=v.get('width',0),v.get('height',0)
            if min(w,ht)<720 or max(w,ht)<1080 or (min(w,ht)>=1080 and max(w,ht)>=1920):continue
            if not v.get('source') or not v.get('license'):continue
            stats['eligible archive metadata']+=1
            r=dict(id=v['id'],personId=g['id'],source=v['source'],license=v['license'],width=w,height=ht,strictGalleryApproved=False,editorialIdentityConfirmed=False,reviewRequired=True)
            records.append(r)
            try:
                u=urllib.parse.urlsplit(v['source'])
                if u.scheme!='https' or u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:') or u.query or u.fragment:raise ValueError('invalid source')
                if source_key(v['source']) in active_sources or source_key(v['source']) in used:raise ValueError('duplicate active or candidate source')
                p=ROOT/'previous/portraits'/(v['id']+'.jpg')
                digest=sha(p)
                if digest in active_digests:raise ValueError('duplicate active bytes')
                with Image.open(p) as original:
                    im=ImageOps.exif_transpose(original).convert('RGB')
                    if im.size!=(w,ht):raise ValueError('stored resolution mismatch')
                    reason=screen(im,'formal',min_short=720,min_long=1080)
                    if reason:raise ValueError('medium solo screen: '+reason)
                    sig=h['dhash'](im)
                for other in g['variants']:
                    with Image.open(ROOT/'previous/portraits'/(other['id']+'.jpg')) as prev:
                        if (sig^h['dhash'](prev)).bit_count()<=6:raise ValueError('near duplicate active portrait')
                used.add(source_key(v['source']))
                r.update(sha256=digest,soloScreen='single-frontal-no-separate-profile',nativeResolution=True,qualityTier='native-medium-720',status='pending live source check')
                pending.append((g,v,r,p,urllib.parse.unquote(u.path[len('/wiki/'):])));stats['offline candidates']+=1
            except Exception as ex:
                r['status']=str(ex)[:180];stats[r['status']]+=1
    limited=False;candidates=[]
    for off in range(0,len(pending),12):
        if limited:break
        part=pending[off:off+12]
        try:
            q=get(action='query',titles='|'.join(t for _,_,_,_,t in part),prop='imageinfo',iiprop='url|size|extmetadata',redirects=1)['query']
            pages={norm(p['title']):p for p in q['pages'].values()}
            alias={norm(r['from']):norm(r['to']) for r in q.get('normalized',[])+q.get('redirects',[])}
            mids=['M'+str(p['pageid']) for p in pages.values() if 'pageid' in p]
            entities=get(action='wbgetentities',ids='|'.join(mids),props='claims').get('entities',{}) if mids else {}
        except urllib.error.HTTPError as ex:
            if ex.code==429:limited=True
            stats['HTTP '+str(ex.code)]+=len(part);continue
        except Exception as ex:
            stats['source batch failure']+=len(part);print(str(ex)[:160],flush=True);continue
        for g,v,r,p,title in part:
            try:
                k=norm(title)
                for _ in range(8):
                    if k not in alias or alias[k]==k:break
                    k=alias[k]
                page=pages[k];i=page['imageinfo'][0];m=i['extmetadata']
                lic=val(m,'LicenseShortName');author=val(m,'Attribution') or val(m,'Artist')
                if lic!=v['license'] or not (re.fullmatch(r'CC0(?: 1.0)?|Public domain',lic,re.I) or (re.fullmatch(r'CC BY(?:-SA)? [0-9.]+(?: [a-z]{2})?',lic,re.I) and author and val(m,'LicenseUrl'))):raise ValueError('source license not confirmed')
                if any(t.strip().casefold() not in ('','personality','personality rights','personality-rights','restriction-personality') for t in re.split(r'[,;|]',val(m,'Restrictions'))):raise ValueError('additional source restrictions')
                if min(i['width'],i['height'])<min(r['width'],r['height']) or max(i['width'],i['height'])<max(r['width'],r['height']):raise ValueError('native source resolution smaller than stored image')
                if not h['eligible_caption'](page):raise ValueError('obsolete or unsuitable source context')
                e=seed[g['id']];canon=report.get('canonicalPeople',{}).get(g['id'],{})
                qid=canon.get('qid') or v.get('qid')
                names=[e['title'].split(' (')[0],e['name']]+canon.get('labels',[])
                structured=bool(qid and exact_depiction(entities.get('M'+str(page['pageid']),{}),qid))
                ev=h['evidence_for'](page,names)
                if not structured and not ev:raise ValueError('source attribution unresolved')
                r.update(sourceMetadataPassed=True,licenseUrl=val(m,'LicenseUrl'),author=author,description=val(m,'ImageDescription')[:1200],sourceEvidence='commons-depicts-statement' if structured else ev[0],sourceName=e['name'] if structured else ev[1],status='pending visual review')
                with Image.open(p) as im:ImageOps.contain(im.convert('RGB'),(320,320)).save(OUT/(v['id']+'-thumb.jpg'),quality=92)
                candidates.append(r);stats['source-linked medium candidates']+=1
            except Exception as ex:
                r['status']=str(ex)[:180];stats[r['status']]+=1
    for off in range(0,len(candidates),24):
        batch=candidates[off:off+24];board=Image.new('RGB',(960,((len(batch)+3)//4)*200),'white');draw=ImageDraw.Draw(board)
        for i,r in enumerate(batch):
            x,y=i%4*240,i//4*200
            with Image.open(OUT/(r['id']+'-thumb.jpg')) as im:
                t=ImageOps.contain(im,(224,166));board.paste(t,(x+(240-t.width)//2,y+4))
            draw.text((x+8,y+174),r['id']+' '+str(r['width'])+'x'+str(r['height']),fill='black')
        board.save(OUT/f'review-{off//24+1:02}.jpg',quality=92)
    uncovered={g['id'] for g in report['groups'] if not g['variants']}
    result=dict(stats=dict(stats),strictCatalogCount=report['newPhotos'],candidateCount=len(candidates),potentialNewPeople=len({r['personId'] for r in candidates}&uncovered),rateLimited=limited,records=records,candidates=candidates,automaticApproval=False)
    (OUT/'medium-review.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print('Independent medium review:',dict(stats),'potential newly covered people',result['potentialNewPeople'],'rateLimited',limited,flush=True)
if __name__=='__main__':main()
