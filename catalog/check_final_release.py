"""Final release guard. A partial candidate catalog is never a completed release."""
import argparse,collections,hashlib,json,pathlib
from PIL import Image

def issues(report,photos,expected_ids):
    errors=[]
    groups=report.get('groups',[])
    actual=[g.get('id') for g in groups]
    if len(actual)!=len(expected_ids) or set(actual)!=set(expected_ids):
        errors.append('Person catalog differs from the approved seed list')
    seen_ids=set();seen_hashes=set()
    missing=0;source_pending=0;visual_pending=0
    for g in groups:
        vs=g.get('variants',[])
        missing+=max(0,5-len(vs))
        if len(vs)!=5:errors.append(str(g.get('id'))+': '+str(len(vs))+'/5 portraits')
        for v in vs:
            ident=v.get('id','')
            if not ident or not all(c.isalnum() or c in '-_' for c in ident):
                errors.append('Invalid photo ID');continue
            if ident in seen_ids:errors.append('Duplicate photo ID: '+ident)
            seen_ids.add(ident)
            if v.get('quarantined') or v.get('soloExcluded'):errors.append('Excluded photo: '+ident)
            if v.get('synthetic'):
                errors.append('Synthetic asset requires separate approved release policy: '+ident)
            if not v.get('sourceEvidence'):
                errors.append('Missing subject attribution evidence: '+ident)
            if not v.get('author') and v.get('license') not in ('Public domain', 'CC0', 'CC0 1.0'):
                errors.append('Missing photographer credit: '+ident)
            if not v.get('source') or not v.get('license') or v.get('sourceMetadataPassed') is not True:source_pending+=1
            if v.get('editorialCompositionVerified') is not True:visual_pending+=1
            for suffix in ('.jpg','-thumb.jpg'):
                p=photos/(ident+suffix)
                try:
                    with Image.open(p) as im:
                        im.load()
                        if suffix=='.jpg':
                            if min(im.size)<1080 or max(im.size)<1920:errors.append('Native resolution below target: '+ident)
                            if im.size!=(v.get('width'),v.get('height')):errors.append('Dimension mismatch: '+ident)
                    h=hashlib.sha256(p.read_bytes()).hexdigest()
                    key='sha256' if suffix=='.jpg' else 'thumbSha256'
                    if h!=v.get(key):errors.append('Missing or mismatched reviewed digest: '+ident+suffix)
                    if suffix=='.jpg':
                        if h in seen_hashes:errors.append('Duplicate photograph bytes: '+ident)
                        seen_hashes.add(h)
                except (OSError,ValueError) as ex:errors.append('Unreadable file: '+ident+suffix)
    if source_pending:errors.append(str(source_pending)+' portraits lack approved source metadata')
    if visual_pending:errors.append(str(visual_pending)+' portraits lack recorded composition approval')
    return dict(ready=not errors,people=len(groups),photos=len(seen_ids),missing=missing,sourcePending=source_pending,compositionPending=visual_pending,errors=errors)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,default=pathlib.Path('catalog-report.json'))
    p.add_argument('--photos',type=pathlib.Path,default=pathlib.Path('app/src/main/assets/portraits'))
    p.add_argument('--seed',type=pathlib.Path,default=pathlib.Path('catalog/seed.json'))
    p.add_argument('--report-only',action='store_true')
    a=p.parse_args()
    seed=json.loads(a.seed.read_text())
    assert len(seed)==148 and len({x['id'] for x in seed})==148
    result=issues(json.loads(a.catalog.read_text()),a.photos,{x['id'] for x in seed})
    pathlib.Path('release-readiness.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps({k:v for k,v in result.items() if k!='errors'},ensure_ascii=False),flush=True)
    if not result['ready'] and not a.report_only:raise SystemExit('Final release refused: catalog is incomplete or unreviewed. See release-readiness.json.')
if __name__=='__main__':main()
