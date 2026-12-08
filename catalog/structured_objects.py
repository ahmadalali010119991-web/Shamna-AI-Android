"""Conservative interpretation of Commons P180 for portrait discovery.

An exact named human must be present. Other depicted items are permitted only
when their Wikidata entity or every explicit instance type is a clearly
non-person object from a bounded vocabulary. Unresolved entities, generic
groups, or another human are not accepted. This is metadata only, never
a visual identity or composition decision.
"""
import re
from depicts_evidence import depicts_ids

OBJECT_LABELS=frozenset({
    'microphone','wireless microphone','lectern','podium','flag','national flag',
    'state flag','military flag','flagpole','coat of arms','emblem','seal',
    'necktie','bow tie','suit','business suit','military uniform','uniform',
    'military rank insignia','medal','ribbon bar','lapel pin','badge',
    'eyeglasses','glasses','watch','wristwatch','chair','table','desk',
    'curtain','backdrop','wall','bookshelf','book','document','paper',
    'pen','flower','flower bouquet','potted plant','bottle','water bottle',
    'drinking glass','headphones','headset','camera','teleprompter'
})

def instance_ids(entity):
    if not isinstance(entity,dict):return set()
    claims=entity.get('claims',{})
    if not isinstance(claims,dict):return set()
    return depicts_ids({'claims':{'P180':claims.get('P31',[])}})

def english(entity):
    if not isinstance(entity,dict):return ''
    label=entity.get('labels',{}).get('en',{})
    return ' '.join(str(label.get('value','')).casefold().split())

def approved_object(entity,entities):
    if not isinstance(entity,dict) or 'missing' in entity:return False
    classes=instance_ids(entity)
    if 'Q5' in classes:return False
    if english(entity) in OBJECT_LABELS:return True
    return bool(classes) and all(
        english(entities.get(q,{})) in OBJECT_LABELS
        and 'Q5' not in instance_ids(entities.get(q,{}))
        for q in classes
    )

def resolve_objects(ids,api,stop,cache):
    """Resolve item and type labels in bounded batches; no permissive fallback."""
    ids={q for q in ids if isinstance(q,str) and re.fullmatch(r'Q[1-9]\d*',q)}
    def fetch(qids):
        pending=sorted(qids-set(cache))
        for start in range(0,len(pending),40):
            if stop():return
            result=api('www.wikidata.org',action='wbgetentities',ids='|'.join(pending[start:start+40]),props='labels|claims',languages='en').get('entities',{})
            for q in pending[start:start+40]:
                if q in result:cache[q]=result[q]
    fetch(ids)
    types={t for q in ids for t in instance_ids(cache.get(q,{}))}
    fetch(types)
    return {q for q in ids if approved_object(cache.get(q),cache)}

def single_named_subject(depicted,target,approved):
    return target in depicted and depicted-{target}<=approved
