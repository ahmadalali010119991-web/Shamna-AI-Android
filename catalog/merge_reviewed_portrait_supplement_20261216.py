"""Add one source- and composition-reviewed photograph to a copy of the exact baseline."""
import hashlib,json,pathlib,shutil
from PIL import Image,ImageOps
ROOT=pathlib.Path('.')
def load(p):return json.loads(p.read_text())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def merge(report, photos, audit_dir, root=ROOT):
    ledger=load(root/'catalog/portrait_original_revision_review_20261216.json')
    e=next(x for x in ledger['entries'] if x['id']=='p041')
    audit=load(audit_dir/'audit.json')
    assert e['decision']=='approved_source_and_composition' and audit['baseline_originals_compared']==1002
    matches=[r for r in audit['results'] if r['id']==e['id'] and r['sha256']==e['sha256']]
    assert len(matches)==1 and matches[0]['decision']=='distinctness_pass' and not matches[0]['matches']
    s=matches[0]['source_record']
    assert s['source_page']==e['source'] and s['license']==e['license'] and s['license_url']==e['licenseUrl']
    p=audit_dir/pathlib.Path(s['file']).name
    assert sha(p)==e['sha256']
    with Image.open(p) as im:
        im.load();assert im.format=='JPEG' and im.size==(e['width'],e['height'])
        assert min(im.size)>=1080 and max(im.size)>=1920
    groups=report['groups'];assert len(groups)==148
    g=next(g for g in groups if g['id']=='p041')
    assert len(g['variants'])<5
    existing=[v for g in groups for v in g.get('variants',[])+g.get('legacy',[])]
    ident='p041-v90'
    assert all(v.get('id')!=ident and v.get('source')!=e['source'] and v.get('sha256')!=e['sha256'] for v in existing)
    before={v['id']:(sha(photos/(v['id']+'.jpg')),sha(photos/(v['id']+'-thumb.jpg'))) for v in existing}
    assert len(before)==len(existing)
    dest=photos/(ident+'.jpg');thumb=photos/(ident+'-thumb.jpg')
    assert not dest.exists() and not thumb.exists()
    shutil.copyfile(p,dest)
    with Image.open(p) as im:
        t=ImageOps.exif_transpose(im).convert('RGB');t.thumbnail((640,640),Image.Resampling.LANCZOS);t.save(thumb,'JPEG',quality=85,optimize=True)
    assert sha(dest)==e['sha256']
    g['variants'].append(dict(id=ident,asset=True,source=e['source'],sourceEvidence=e['sourceEvidence'],sourceMetadataPassed=True,sourceReview='independent exact source page and original history audit',author=e['author'],license=e['license'],licenseUrl=e['licenseUrl'],width=e['width'],height=e['height'],date=e['date'],kind='formal',historicalOnly=True,editorialCompositionVerified=True,editorialSoloVerified=True,editorialIdentityConfirmed=False,reviewRequired=True,soloScreen='editorial-original-single-person',sha256=sha(dest),thumbSha256=sha(thumb)))
    assert all(sha(photos/(i+'.jpg'))==a and sha(photos/(i+'-thumb.jpg'))==b for i,(a,b) in before.items())
    coverage={g['id']:len(g['variants']) for g in groups}
    active=[v for g in groups for v in g['variants']]
    report.update(coverage=coverage,newPhotos=len(active),peopleWithNew=sum(n>0 for n in coverage.values()),peopleWithFive=sum(n>=5 for n in coverage.values()),sourceCoverage=dict(candidates=len(active),metadataConfirmed=sum(v.get('sourceMetadataPassed') is True for v in active),identityConfirmed=sum(v.get('editorialIdentityConfirmed') is True for v in active)),perPersonReviewCoverage={g['id']:dict(candidates=len(g['variants']),metadataConfirmed=sum(v.get('sourceMetadataPassed') is True for v in g['variants']),missing=max(0,5-len(g['variants']))) for g in groups})
    return dict(added=1,photo=ident,baseline_assets_preserved=len(before)*2,active_after=len(active),active_before=len(active)-1,production_approved=False)
if __name__=='__main__':
    report=load(ROOT/'previous/catalog-report.json')
    coverage=load(ROOT/'portrait-coverage/coverage.json')
    assert len(coverage)==148
    ids={p['id'] for g in coverage for p in g['photos']}
    actual={p['id'] for g in report['groups'] for p in g['variants']}
    assert ids==actual and len(ids)==193,'Exact active baseline required'
    result=merge(report,ROOT/'previous/portraits',ROOT/'portrait-audit-input')
    out=ROOT/'portrait-merge-preflight';out.mkdir(exist_ok=True)
    (out/'report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    (out/'catalog-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    for suffix in ('.jpg','-thumb.jpg'):
        shutil.copyfile(ROOT/'previous/portraits'/('p041-v90'+suffix),out/('p041-v90'+suffix))
    print('Portrait merge preflight:',result,flush=True)
