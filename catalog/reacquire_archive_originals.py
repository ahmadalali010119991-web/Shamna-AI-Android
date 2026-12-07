"""Reacquire native-resolution originals for low-resolution archived portraits.
Exact already-known sources only; separate from broad discovery and release gallery.
No artificial upscaling or facial identity inference.
"""
import argparse,ast,collections,hashlib,html,io,json,pathlib,re,time,urllib.error,urllib.parse,urllib.request
import cv2,numpy as np
from PIL import Image,ImageOps,ImageDraw
from depicts_evidence import exact_depiction
from solo_catalog import load_screen,VISUAL_MULTI,VISUAL_UNCERTAIN
ROOT=pathlib.Path(__file__).resolve().parents[1]
def helpers():
    src=ast.parse((ROOT/'catalog/editorial_depicts.py').read_text())
    names={'norm','val','safeurl','classify','metadata','normalized_name','caption_risk','eligible_caption','evidence_for','event_key','event_caption','same_caption_event','dhash'}
    nodes=[n for n in src.body if isinstance(n,ast.FunctionDef) and n.name in names]
    env=dict(re=re,html=html,urllib=urllib,np=np)
    exec(compile(ast.Module(body=nodes,type_ignores=[]),'<source helpers>','exec'),env)
    return env
def targets(data):
    blocked=set(VISUAL_MULTI+VISUAL_UNCERTAIN)
    for g in data['groups']:
        if len(g['variants'])>=5:continue
        for v in g['legacy']:
            if v.get('soloExcluded') or v.get('reviewDecision') or v.get('quarantined') or v['id'] in blocked:continue
            if min(v.get('width',0),v.get('height',0))>=1080 and max(v.get('width',0),v.get('height',0))>=1920:continue
            if not v.get('source') or not v.get('license'):continue
            u=urllib.parse.urlsplit(v['source'])
            if u.scheme!='https' or u.hostname!='commons.wikimedia.org' or not u.path.startswith('/wiki/File:'):continue
            if u.query or u.fragment or u.username or u.password:continue
            title=urllib.parse.unquote(u.path[len('/wiki/'):])
            if not title or '|' in title or '\n' in title:continue
            yield g,v,title
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    p.add_argument('--medium-review',type=pathlib.Path)
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    data=json.loads(a.catalog.read_text())
    seed={e['id']:e for e in json.loads((ROOT/'catalog/seed.json').read_text())}
    h=helpers();norm=h['norm'];screen=load_screen();stats=collections.Counter();records=[]
    pending=list(targets(data))
    if a.medium_review:
        # Only visually reviewed medium-resolution photos with source metadata
        # and exact archived byte hashes qualify for the targeted recovery.
        approved={'p012','p025','p044','p045','p048','p082','p102','p119','p127','p129','p140','p141','p142','p028','p110','p113','p121','p131','p133','p147','p072','p107','p137','p076','p138','p073','p104','p134','p145'}
        reviewed={r['id']:r for r in json.loads(a.medium_review.read_text())['candidates'] if r['id'] in approved and r.get('sourceMetadataPassed') is True}
        pending=[(g,v,t) for g,v,t in pending if v['id'] in reviewed and reviewed[v['id']]['source']==v['source'] and reviewed[v['id']]['personId']==g['id'] and hashlib.sha256((a.photos/(v['id']+'.jpg')).read_bytes()).hexdigest()==reviewed[v['id']]['sha256']]
    stats['eligible archived sources']=len(pending)
    deadline=time.monotonic()+900;limited=False;requests=0
    def get(host,path,maxsize=8_000_000):
        nonlocal limited,requests
        if limited or time.monotonic()>deadline:raise RuntimeError('request budget reached')
        assert host in ('commons.wikimedia.org','upload.wikimedia.org')
        time.sleep(1.0);requests+=1
        try:
            with urllib.request.urlopen(urllib.request.Request('https://'+host+path,headers={'User-Agent':'MidanStudio/archive-original-recovery (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'}),timeout=16) as r:
                raw=r.read(maxsize+1)
                if len(raw)>maxsize:raise ValueError('response size')
                return raw
        except urllib.error.HTTPError as ex:
            if ex.code==429:limited=True
            raise
    def api(**kw):
        return json.loads(get('commons.wikimedia.org','/w/api.php?'+urllib.parse.urlencode(dict(format='json',**kw))))
    accepted_by_person=collections.defaultdict(list);digest_seen=set()
    for off in range(0,len(pending),20):
        if limited or time.monotonic()>deadline:break
        batch=pending[off:off+20]
        try:
            q=api(action='query',titles='|'.join(dict.fromkeys(t for g,v,t in batch)),prop='imageinfo',iiprop='url|size|extmetadata',iiurlwidth=3200,redirects=1)['query']
            pages={norm(p['title']):p for p in q['pages'].values()}
            alias={norm(r['from']):norm(r['to']) for r in q.get('normalized',[])+q.get('redirects',[])}
            ids=['M'+str(p['pageid']) for p in pages.values() if 'pageid' in p]
            entities=api(action='wbgetentities',ids='|'.join(ids),props='claims').get('entities',{}) if ids else {}
        except Exception as ex:
            stats['metadata batch failure']+=1;print('Metadata batch',off,str(ex)[:140],flush=True);continue
        for g,v,title in batch:
            if limited or time.monotonic()>deadline:break
            row=dict(personId=g['id'],originalId=v['id'],originalSource=v['source'],sourceMetadataPassed=False,galleryApproved=False,editorialIdentityConfirmed=False,reviewRequired=True)
            records.append(row)
            try:
                key=norm(title)
                for _ in range(8):
                    if key not in alias or alias[key]==key:break
                    key=alias[key]
                page=pages[key]
                m=h['metadata'](page,allow_source_crop=bool(a.medium_review))
                if not m:raise ValueError('native resolution or source rights not eligible')
                if m['license']!=v['license']:raise ValueError('license changed')
                if not h['eligible_caption'](page):raise ValueError('obsolete or unsuitable source context')
                e=seed[g['id']];canon=data.get('canonicalPeople',{}).get(g['id'],{})
                names=[e['title'].split(' (')[0],e['name']]+canon.get('labels',[])
                qid=canon.get('qid')
                structured=bool(qid and exact_depiction(entities.get('M'+str(page['pageid']),{}),qid))
                ev=h['evidence_for'](page,names)
                if not structured and not ev:raise ValueError('source attribution not confirmed')
                if m.get('sourceCrop') and not (structured or (ev and ev[0]=='source-title-and-description')):raise ValueError('cropped source attribution requires stronger evidence')
                if any(h['event_key'](x['source'])==h['event_key'](m['source']) or h['same_caption_event'](x,m) for x in g['variants']+accepted_by_person[g['id']]):
                    raise ValueError('same event or source already active')
                if len(g['variants'])+len(accepted_by_person[g['id']])>=5:raise ValueError('five candidate slots filled')
                row.update(archivedSourceCrop=bool(m.get('sourceCrop')),source=m['source'],license=m['license'],licenseUrl=m['licenseUrl'],author=m['author'],sourceMetadataPassed=True,sourceEvidence='commons-depicts-statement' if structured else ev[0],sourceName=e['name'] if structured else ev[1],sourceQid=qid,description=m['description'],kind=m['kind'])
                im=None;reason='image unavailable'
                for url in m['urls']:
                    u=urllib.parse.urlsplit(url)
                    try:
                        raw=get(u.hostname,u.path+('?' + u.query if u.query else ''),30_000_000)
                        with Image.open(io.BytesIO(raw)) as src:
                            if src.width*src.height>60_000_000:raise ValueError('pixel count')
                            img=ImageOps.exif_transpose(src).convert('RGB')
                        img.thumbnail((3200,3200),Image.Resampling.LANCZOS)
                        reason=screen(img,m['kind'])
                        if reason=='resolution':continue
                        if reason:break
                        im=img;break
                    except Exception as ex:
                        reason=str(ex)[:120]
                        if limited:break
                if im is None:raise ValueError('solo screen: '+reason)
                # Cross-check against all currently active portraits for the same person.
                sig=h['dhash'](im)
                for other in g['variants']:
                    with Image.open(a.photos/(other['id']+'.jpg')) as prev:
                        if (sig^h['dhash'](prev)).bit_count()<=6:raise ValueError('near duplicate')
                if any((sig^x['signature']).bit_count()<=6 for x in accepted_by_person[g['id']]):raise ValueError('near duplicate')
                digest=hashlib.sha256(im.resize((128,128)).tobytes()).hexdigest()
                if digest in digest_seen:raise ValueError('duplicate')
                digest_seen.add(digest)
                ident=v['id']+'-native-hd'
                im.save(a.out/(ident+'.jpg'),quality=92,optimize=True)
                thumb=im.copy();thumb.thumbnail((320,320));thumb.save(a.out/(ident+'-thumb.jpg'),quality=88)
                row.update(id=ident,width=im.width,height=im.height,sha256=hashlib.sha256((a.out/(ident+'.jpg')).read_bytes()).hexdigest(),soloScreen='single-frontal-no-separate-profile',status='composition review pending')
                accepted_by_person[g['id']].append(dict(row,signature=sig))
                stats['native HD candidates']+=1
                print('Recovered',ident,im.size,flush=True)
            except Exception as ex:
                row['status']=str(ex)[:160];stats[row['status']]+=1
    candidates=[x for x in records if x.get('id')]
    for off in range(0,len(candidates),24):
        batch=candidates[off:off+24];board=Image.new('RGB',(960,((len(batch)+3)//4)*200),'white');draw=ImageDraw.Draw(board)
        for i,v in enumerate(batch):
            x,y=i%4*240,i//4*200
            with Image.open(a.out/(v['id']+'-thumb.jpg')) as im:
                t=ImageOps.contain(im.convert('RGB'),(224,166));board.paste(t,(x+(240-t.width)//2,y+4))
            draw.text((x+8,y+174),v['id'],fill='black')
        board.save(a.out/f'review-{off//24+1:02}.jpg',quality=90)
    (a.out/'native-recovery.json').write_text(json.dumps(dict(stats=dict(stats),requests=requests,rateLimited=limited,records=records,candidates=candidates),ensure_ascii=False,indent=2))
    print('Native recovery:',dict(stats),'requests',requests,'rateLimited',limited,flush=True)
if __name__=='__main__':main()
