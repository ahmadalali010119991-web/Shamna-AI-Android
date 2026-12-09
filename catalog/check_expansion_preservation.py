"""Fail closed if an acquisition batch silently loses previously approved portraits."""
import argparse,hashlib,json,pathlib

def verify(baseline,expanded,photos):
    old={g['id']:g for g in baseline['groups']}
    new={g['id']:g for g in expanded['groups']}
    if set(old)!=set(new) or len(old)!=len(baseline['groups']) or len(new)!=len(expanded['groups']):
        raise ValueError('Person roster changed during expansion')
    checked=0
    missing=[]
    for gid,g in old.items():
        current={v['id']:v for v in new[gid]['variants']}
        for v in g['variants']:
            if v.get('sourceMetadataPassed') is not True or v.get('editorialCompositionVerified') is not True:
                continue
            w=current.get(v['id'])
            if w is None:
                missing.append(v['id'])
                continue
            for key in ('source','license','author','width','height','sha256','thumbSha256','sourceMetadataPassed','editorialCompositionVerified'):
                if w.get(key)!=v.get(key):
                    raise ValueError(f"{v['id']}: approved {key} changed")
            for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')):
                p=photos/(v['id']+suffix)
                if not v.get(key) or hashlib.sha256(p.read_bytes()).hexdigest()!=v[key]:
                    raise ValueError(f"{v['id']}{suffix}: approved bytes changed")
            checked+=1
    if missing:
        raise ValueError('Approved portraits missing from active catalog: '+', '.join(missing))
    return checked

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--baseline',type=pathlib.Path,required=True)
    p.add_argument('--expanded',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    a=p.parse_args()
    print('Previously approved portraits preserved:',verify(json.loads(a.baseline.read_text()),json.loads(a.expanded.read_text()),a.photos))
