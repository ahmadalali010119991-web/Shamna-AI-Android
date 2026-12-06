"""Read Commons source metadata; do not identify people from visual features."""
import re
def depicts_ids(entity):
    if not isinstance(entity,dict):return set()
    claims=entity.get('statements',entity.get('claims',{}))
    if not isinstance(claims,dict):return set()
    rows=claims.get('P180',[])
    if not isinstance(rows,list):return set()
    found=set()
    for claim in rows:
        if not isinstance(claim,dict) or claim.get('rank')=='deprecated':continue
        snak=claim.get('mainsnak',{})
        if not isinstance(snak,dict) or snak.get('snaktype','value')!='value':continue
        datavalue=snak.get('datavalue',{})
        if not isinstance(datavalue,dict):continue
        value=datavalue.get('value',{})
        if not isinstance(value,dict):continue
        q=value.get('id')
        if not q and type(value.get('numeric-id')) is int and value.get('entity-type')=='item':
            q='Q'+str(value['numeric-id'])
        if isinstance(q,str) and re.fullmatch(r'Q[1-9]\d*',q):found.add(q)
    return found
def exact_depiction(entity,qid):
    return isinstance(qid,str) and qid in depicts_ids(entity)
