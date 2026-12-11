"""Build-time bulk structured portrait discovery, no runtime dependency.

Search several canonical human IDs in one Commons query. Search hits are
leads only: re-read exact MediaInfo claims, require a single named human
subject (with independently permitted objects), and use the existing
source/rights/native-resolution/solo/duplicate gates. Keep network calls
serial, preserve prior search ledgers, and never mark individual searches
completed because a shared result page may favour one subject.
"""
import re
from collections import defaultdict, deque

TERMS=('intitle:portrait','intitle:headshot','intitle:official','intitle:speech','intitle:crop','')
BATCH_SIZE=4
OFFSETS=(0,50,100)
def chunks(seq,n):
    for i in range(0,len(seq),n):
        yield seq[i:i+n]

def query_for(qids,term):
    if not qids or len(qids)>BATCH_SIZE or len(set(qids))!=len(qids) or any(not re.fullmatch(r'Q[1-9]\d*',q) for q in qids):
        raise ValueError('invalid canonical batch')
    if term not in TERMS:raise ValueError('invalid query term')
    return 'haswbstatement:'+'|'.join('P180='+q for q in qids)+' filetype:bitmap'+(' '+term if term else '')

def interleave(rows,order):
    queues={q:deque(rows.get(q,[])) for q in order}
    while any(queues.values()):
        for q in order:
            if queues[q]:yield q,queues[q].popleft()

def discover(people,qids,api,getpages,metadata,eligible_caption,depicts_ids,resolve_objects,single_named_subject,object_cache,add,stop,durable,coverage,completed,budget=60):
    # Stable batches of canonical IDs; an ID collision is not safe to assign.
    owners=defaultdict(list)
    for p in people:
        q=qids.get(p['id'])
        if isinstance(q,str) and re.fullmatch(r'Q[1-9]\d*',q):owners[q].append(p)
    targets=[(q,ps[0]) for q,ps in owners.items() if len(ps)==1]
    # Stable grouping across runs. Prioritize groups with greatest unfilled
    # coverage, but keep the group membership independent of changing counts.
    targets.sort(key=lambda t:(t[1]['country']!='سورية',t[1]['id']))
    batches=list(chunks(targets,BATCH_SIZE))
    batches.sort(key=lambda b:(min(coverage(p['id']) for _,p in b),b[0][1]['country']!='سورية',b[0][1]['id']))
    queries=0
    for term in TERMS:
      for offset in OFFSETS:
       for batch in batches:
        if stop() or queries>=budget:return queries
        order=[q for q,p in batch];mapping=dict(batch)
        if all(coverage(p['id'])>=5 for _,p in batch):continue
        key='v1|'+','.join(order)+'|'+term+'|'+str(offset)
        if key in completed:continue
        queries+=1
        try:
            pages=getpages(generator='search',gsrnamespace=6,gsrsearch=query_for(order,term),gsrlimit=50,gsroffset=offset)
            possible=[]
            for page in pages:
                if not eligible_caption(page):continue
                m=metadata(page,allow_source_crop=True)
                mid=page.get('pageid')
                if m and type(mid) is int and mid>0:possible.append((page,m,'M'+str(mid)))
            options=defaultdict(list)
            for part in chunks(possible,15):
                if stop():break
                ids=[mid for _,_,mid in part]
                entities=api('commons.wikimedia.org',action='wbgetentities',ids='|'.join(ids),props='claims').get('entities',{})
                if any(mid not in entities or entities[mid].get('missing') is not None for mid in ids):
                    raise ValueError('incomplete MediaInfo response')
                records=[(m,mid,depicts_ids(entities[mid])) for _,m,mid in part]
                extras=set()
                for _,_,items in records:
                    matches=items.intersection(mapping)
                    if len(matches)==1:extras.update(items-matches)
                allowed=resolve_objects(extras,api,stop,object_cache)
                if stop():break
                for m,mid,items in records:
                    matches=items.intersection(mapping)
                    if len(matches)!=1:continue
                    q=next(iter(matches));p=mapping[q]
                    if coverage(p['id'])>=5 or durable(p['id'],m['source']):continue
                    if not single_named_subject(items,q,allowed):continue
                    m.update(sourceEvidence='commons-depicts-statement',sourceName=p['name'],sourceQid=q,sourceMediaInfo=mid,singleStructuredSubject=True,sourceDepictedObjects=sorted(items-{q}),discoveryMethod='bulk-canonical-depicts',reviewRequired=True)
                    options[q].append(m)
            for rows in options.values():rows.sort(key=lambda m:(m['kind']!='formal',m['kind']!='statement',m['source']))
            for q,m in interleave(options,order):
                if stop():break
                p=mapping[q]
                if coverage(p['id'])<5 and not durable(p['id'],m['source']):add(p,m)
            if not stop() and all(coverage(mapping[q]['id'])>=5 or durable(mapping[q]['id'],m['source']) for q,rows in options.items() for m in rows):
                completed.add(key)
        except Exception as err:
            print('Bulk canonical search',','.join(order),str(err)[:160],flush=True)
    return queries
