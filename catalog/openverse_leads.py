"""Build-time discovery only: Openverse results are leads, never approved assets.
Original source rights and attribution, native resolution, solo composition
and duplicate verification remain mandatory before the library accepts a photo.
No credentials, scraping, image downloads or runtime dependency.
"""
import argparse,json,pathlib,re,time,unicodedata,urllib.parse,urllib.request,urllib.error
from source_backoff import fetch_json, SourceCooldown
from collections import defaultdict

LICENSES={'cc0','pdm','by','by-sa'}
def norm(s):
    s=unicodedata.normalize('NFKC',str(s or '')).casefold()
    return ' '.join(re.findall(r'\w+',s,re.UNICODE))
def named(title,name):
    n=norm(name)
    return bool(len(n)>=5 and ' '+n+' ' in ' '+norm(title)+' ')
def https(s):
    if not isinstance(s,str) or len(s)>2048:return ''
    try:
        u=urllib.parse.urlsplit(s)
        if u.scheme!='https' or not u.hostname or u.username or u.password or u.port not in (None,443):return ''
        return s
    except ValueError:return ''
def candidate(row,p):
    if not isinstance(row,dict) or row.get('license') not in LICENSES or row.get('mature') is True:return None
    if row.get('category') not in (None,'photograph'):return None
    if type(row.get('width')) is not int or type(row.get('height')) is not int:return None
    if min(row['width'],row['height'])<1080 or max(row['width'],row['height'])<1920:return None
    title=str(row.get('title',''))
    names=[p['title'].split(' (')[0],p['name']]
    if not any(named(title,n) for n in names):return None
    landing=https(row.get('foreign_landing_url'));url=https(row.get('url'));license_url=https(row.get('license_url'))
    if not landing or not url or not license_url:return None
    # Explicitly separate Wikimedia-origin hits from alternative providers.
    host=urllib.parse.urlsplit(landing).hostname
    if host=='commons.wikimedia.org' or host.endswith('.wikimedia.org') or host.endswith('.wikipedia.org'):return None
    if row['license'] in ('by','by-sa') and not str(row.get('creator') or '').strip():return None
    return dict(personId=p['id'],title=title[:300],originalPage=landing,imageUrl=url,license=row['license'],licenseUrl=license_url,creator=str(row.get('creator') or '')[:300],source=str(row.get('source') or '')[:80],width=row['width'],height=row['height'],discovery='openverse',status='unverified-source-lead',reviewRequired=True)
def run(seed,coverage,prior,fetch,budget=30,clock=time.monotonic):
    counts={r['id']:r['screened'] for r in coverage}
    done=set(prior.get('completedQueries',[]));leads={(x['personId'],x['originalPage']):x for x in prior.get('leads',[])}
    existing=defaultdict(set)
    for r in coverage:
        for v in r.get('photos',[]):existing[r['id']].add(v.get('source'))
    people=sorted(seed,key=lambda p:(counts.get(p['id'],0),p['country']!='سورية',p['id']))
    used=0;deferred=False
    for p in people:
        if used>=budget or counts.get(p['id'],0)>=5:break
        names=list(dict.fromkeys([p['title'].split(' (')[0],p['name']]))
        for name in names:
            if used>=budget:break
            key=p['id']+'|'+name
            if key in done:continue
            used+=1
            try:
                payload=fetch(name)
                rows=payload.get('results')
                if not isinstance(rows,list):raise ValueError('incomplete Openverse response')
                for row in rows:
                    m=candidate(row,p)
                    if m and m['originalPage'] not in existing[p['id']]:
                        leads[(p['id'],m['originalPage'])]=m
                done.add(key)
            except SourceCooldown:
                deferred=True;break
            except Exception as e:
                print('Source lead deferred:',p['id'],str(e)[:100],flush=True)
        if deferred:break
    return dict(completedQueries=sorted(done),leads=sorted(leads.values(),key=lambda x:(x['personId'],x['originalPage'])),queriesThisRun=used,sourceCooldown=deferred,approvedPhotos=0)
def main():
    a=argparse.ArgumentParser()
    a.add_argument('--seed',type=pathlib.Path,default=pathlib.Path('catalog/seed.json'))
    a.add_argument('--coverage',type=pathlib.Path,required=True)
    a.add_argument('--prior',type=pathlib.Path)
    a.add_argument('--output',type=pathlib.Path,required=True)
    a.add_argument('--budget',type=int,default=30)
    p=a.parse_args();deadline=time.monotonic()+360
    def fetch(name):
        def request():
            time.sleep(5)
            if time.monotonic()>=deadline:raise SourceCooldown('time budget')
            q=urllib.parse.urlencode(dict(q='"'+name+'"',page_size=20,license='cc0,pdm,by,by-sa',mature='false'))
            req=urllib.request.Request('https://api.openverse.org/v1/images/?'+q,headers={'User-Agent':'MidanStudio/catalog-discovery (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)','Accept':'application/json'})
            with urllib.request.urlopen(req,timeout=18) as r:
                body=r.read(2_000_001)
                if len(body)>2_000_000:raise ValueError('response size')
                return body,r.headers
        return fetch_json(request,deadline=deadline)
    prior=json.loads(p.prior.read_text()) if p.prior and p.prior.exists() else {}
    result=run(json.loads(p.seed.read_text()),json.loads(p.coverage.read_text()),prior,fetch,max(1,min(30,p.budget)))
    p.output.parent.mkdir(parents=True,exist_ok=True)
    p.output.write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print('Independent source leads:',len(result['leads']),'queries:',result['queriesThisRun'],'cooldown:',result['sourceCooldown'],'approved photos: 0',flush=True)
if __name__=='__main__':main()
