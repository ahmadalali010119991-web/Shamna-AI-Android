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
def candidate(row,p,*,expanded=False):
    if not isinstance(row,dict) or row.get('license') not in LICENSES or row.get('mature') is True:return None
    if row.get('category') not in (None,'photograph'):return None
    dimensions_known=type(row.get('width')) is int and type(row.get('height')) is int
    if not dimensions_known and not expanded:return None
    if dimensions_known and (min(row['width'],row['height'])<1080 or max(row['width'],row['height'])<1920):return None
    title=str(row.get('title',''))
    names=[p['title'].split(' (')[0],p['name']]
    title_match=any(named(title,n) for n in names)
    tags=[t.get('name','') for t in (row.get('tags') or []) if isinstance(t,dict) and t.get('accuracy') is None]
    tag_match=any(norm(t)==norm(n) for t in tags for n in names if len(norm(n))>=5)
    if not title_match and not (expanded and tag_match):return None
    landing=https(row.get('foreign_landing_url'));url=https(row.get('url'));license_url=https(row.get('license_url'))
    if not landing or not url or not license_url:return None
    # Explicitly separate Wikimedia-origin hits from alternative providers.
    host=urllib.parse.urlsplit(landing).hostname
    if host=='commons.wikimedia.org' or host.endswith('.wikimedia.org') or host.endswith('.wikipedia.org'):return None
    if row['license'] in ('by','by-sa') and not str(row.get('creator') or '').strip():return None
    return dict(personId=p['id'],title=title[:300],originalPage=landing,imageUrl=url,license=row['license'],licenseUrl=license_url,creator=str(row.get('creator') or '')[:300],source=str(row.get('source') or '')[:80],width=row.get('width'),height=row.get('height'),dimensionCheckRequired=not dimensions_known,attributionHint='title' if title_match else 'exact-name-tag (not identity proof)',discovery='openverse',status='unverified-source-lead',reviewRequired=True)
def run(seed,coverage,prior,fetch,budget=30,clock=time.monotonic,expanded=False):
    counts={r['id']:r['screened'] for r in coverage}
    done=set(prior.get('completedQueries',[]));leads={(x['personId'],x['originalPage']):x for x in prior.get('leads',[])}
    existing=defaultdict(set)
    for r in coverage:
        for v in r.get('photos',[]):existing[r['id']].add(v.get('source'))
    people=sorted(seed,key=lambda p:(counts.get(p['id'],0),p['country']!='سورية',p['id']))
    used=0;deferred=False;raw_results=0;eligible_results=0
    for p in people:
        if used>=budget or counts.get(p['id'],0)>=5:break
        names=list(dict.fromkeys([p['title'].split(' (')[0],p['name']]))
        if expanded:names=names[:1]
        for name in names:
            if used>=budget:break
            key=('v2|' if expanded else '')+p['id']+'|'+name
            if key in done:continue
            used+=1
            try:
                payload=fetch(name)
                rows=payload.get('results')
                if not isinstance(rows,list):raise ValueError('incomplete Openverse response')
                raw_results+=len(rows)
                for row in rows:
                    m=candidate(row,p,expanded=expanded)
                    if m:eligible_results+=1
                    if m and m['originalPage'] not in existing[p['id']]:
                        leads[(p['id'],m['originalPage'])]=m
                done.add(key)
            except SourceCooldown:
                deferred=True;break
            except urllib.error.HTTPError as e:
                if e.code in (401,403):
                    print('Openverse access unavailable: HTTP',e.code,'; stop source without marking query complete',flush=True)
                    deferred=True;break
                print('Source lead deferred:',p['id'],str(e)[:100],flush=True)
            except Exception as e:
                print('Source lead deferred:',p['id'],str(e)[:100],flush=True)
        if deferred:break
    return dict(completedQueries=sorted(done),leads=sorted(leads.values(),key=lambda x:(x['personId'],x['originalPage'])),queriesThisRun=used,rawResultsThisRun=raw_results,eligibleResultsThisRun=eligible_results,sourceCooldown=deferred,approvedPhotos=0)
def main():
    a=argparse.ArgumentParser()
    a.add_argument('--seed',type=pathlib.Path,default=pathlib.Path('catalog/seed.json'))
    a.add_argument('--coverage',type=pathlib.Path,required=True)
    a.add_argument('--prior',type=pathlib.Path)
    a.add_argument('--output',type=pathlib.Path,required=True)
    a.add_argument('--budget',type=int,default=30)
    a.add_argument('--expanded',action='store_true')
    p=a.parse_args();deadline=time.monotonic()+360
    def fetch(name):
        def request():
            time.sleep(5)
            if time.monotonic()>=deadline:raise SourceCooldown('time budget')
            params=dict(q='"'+name+'"',page_size=20,license='cc0,pdm,by,by-sa',mature='false')
            if p.expanded:params.update(q=name,page_size=50,excluded_source='wikimedia')
            q=urllib.parse.urlencode(params)
            req=urllib.request.Request('https://api.openverse.org/v1/images/?'+q,headers={'User-Agent':'MidanStudio/catalog-discovery (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)','Accept':'application/json'})
            with urllib.request.urlopen(req,timeout=18) as r:
                body=r.read(2_000_001)
                if len(body)>2_000_000:raise ValueError('response size')
                return body,r.headers
        return fetch_json(request,deadline=deadline)
    prior=json.loads(p.prior.read_text()) if p.prior and p.prior.exists() else {}
    result=run(json.loads(p.seed.read_text()),json.loads(p.coverage.read_text()),prior,fetch,max(1,min(30,p.budget)),expanded=p.expanded)
    p.output.parent.mkdir(parents=True,exist_ok=True)
    p.output.write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print('Independent source leads:',len(result['leads']),'queries:',result['queriesThisRun'],'raw results:',result['rawResultsThisRun'],'eligible leads:',result['eligibleResultsThisRun'],'cooldown:',result['sourceCooldown'],'approved photos: 0',flush=True)
if __name__=='__main__':main()
