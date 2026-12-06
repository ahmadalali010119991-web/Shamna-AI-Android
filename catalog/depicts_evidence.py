"""Commons source metadata helpers; never infer identity from facial features."""
import re
def depicts_ids(entity):
    claims=entity.get('statements',entity.get('claims',{}))
    found=set()
    for claim in claims.get('P180',[]):
        if claim.get('rank')=='deprecated':continue
        value=claim.get('mainsnak',{}).get('datavalue',{}).get('value',{})
        if not isinstance(value,dict):continue
        q=value.get('id')
        if not q and isinstance(value.get('numeric-id'),int) and value.get('entity-type')=='item':
            q='Q'+str(value['numeric-id'])
        if isinstance(q,str) and re.fullmatch(r'Q[1-9]\d*',q):found.add(q)
    return found
def exact_depiction(entity,qid):
    return isinstance(qid,str) and qid in depicts_ids(entity)
