"""Find additional portraits by canonical regional-language names.

Canonical labels are discovery leads; independent caption attribution, rights,
native resolution, duplicate screening and editorial review still apply.
"""
from language_portraits import preferred_editions, BASE_EDITIONS

TERMS={'fa':'پرتره','he':'דיוקן','it':'ritratto','nl':'portret','sv':'porträtt',
       'no':'portrett','nn':'portrett','da':'portræt','fi':'muotokuva',
       'pl':'portret','el':'πορτρέτο','uk':'портрет','ru':'портрет',
       'zh':'肖像','hi':'चित्र','bn':'প্রতিকৃতি','ta':'உருவப்படம்',
       'ur':'تصویر','id':'potret','ms':'potret','ja':'肖像','ko':'초상',
       'pt':'retrato','af':'portret','am':'ፎቶ','sw':'picha',
       'ha':'hoto','yo':'àwòrán','ig':'foto','so':'sawir'}

def discover(people,qids,api,getpages,metadata,evidence_for,eligible_caption,
             add,stop,completed,durable,coverage,budget=60):
    queries=0
    for start in range(0,len(people),20):
        if stop() or queries>=budget:return queries
        batch=people[start:start+20]
        pending=[p for p in batch if p['id'] in qids and coverage(p['id'])<5
                 and any((qids[p['id']],lang) not in completed for lang in preferred_editions(p)
                         if lang not in BASE_EDITIONS and lang in TERMS)]
        if not pending:continue
        languages=sorted({lang for p in pending for lang in preferred_editions(p)
                          if lang not in BASE_EDITIONS and lang in TERMS})
        try:
            entities=api('www.wikidata.org',action='wbgetentities',
                         ids='|'.join(qids[p['id']] for p in pending),
                         props='labels',languages='|'.join(languages)).get('entities',{})
        except Exception as err:
            print('Regional labels:',str(err)[:160],flush=True);continue
        for p in pending:
            qid=qids[p['id']]
            if qid not in entities:continue
            for lang in preferred_editions(p):
                if stop() or queries>=budget:return queries
                if coverage(p['id'])>=5:break
                if lang not in TERMS or (qid,lang) in completed:continue
                label=entities[qid].get('labels',{}).get(lang,{}).get('value','')
                if len(label.strip())<3 or any(c in label for c in '"|\r\n'):
                    completed.add((qid,lang));continue
                queries+=1
                try:
                    pages=getpages(generator='search',gsrnamespace=6,
                                   gsrsearch='intitle:"'+label+'" '+TERMS[lang]+' filetype:bitmap',
                                   gsrlimit=40)
                    seen=set();options=[]
                    for page in pages:
                        if not eligible_caption(page):continue
                        proof=evidence_for(page,[label,p['title'].split(' (')[0],p['name']])
                        if not proof or proof[0] not in ('source-title-and-description','source-leading-description'):continue
                        m=metadata(page,allow_source_crop=True)
                        if not m or m['source'] in seen:continue
                        seen.add(m['source'])
                        m.update(sourceEvidence=proof[0],sourceName=proof[1],sourceQid=qid,
                                 discoveryMethod='regional-canonical-label',discoveryLanguage=lang,
                                 reviewRequired=True)
                        options.append(m)
                    options.sort(key=lambda m:(m['kind']!='formal',m['kind']!='statement',m['source']))
                    for m in options:
                        if stop() or coverage(p['id'])>=5:break
                        if not durable(p['id'],m['source']):add(p,m)
                    if all(durable(p['id'],m['source']) for m in options):
                        completed.add((qid,lang))
                except Exception as err:
                    print('Regional portrait search',p['id'],lang,str(err)[:140],flush=True)
    return queries
