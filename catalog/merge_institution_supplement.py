"""Add reviewed institutional originals from pinned collection checkpoints.
Never replace prior variants or admit unreviewed files. Offline app assets only.
"""
import hashlib, json, pathlib, re
from PIL import Image, ImageOps

ROOT=pathlib.Path(__file__).resolve().parents[1]
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
GROUPS={
'b10050':('مقر البرلمان البريطاني','المملكة المتحدة','قصر وستمنستر البرلمان لندن','X050'),
'b10054':('مقر وزارة الخارجية التركية','تركيا','الخارجية التركية أنقرة','X054'),
'b10046':('مقر الرئاسة التركية','تركيا','الرئاسة التركية المجمع الرئاسي أنقرة','X046'),
}
def merge(rows, assets, root=ROOT):
    ledger=json.loads((root/'catalog/institution_supplement_preflight_20261216.json').read_text())
    entries=ledger['entries']
    assert len(entries)==6 and len({e['sha256'] for e in entries})==6
    groups={g['id']:g for g in rows}
    previous={v['id']:(v['sha256'],v['thumbSha256']) for g in rows for v in g['variants']}
    assert len(previous)==38
    directory=assets/'portraits'
    assert all(sha(directory/(i+'.jpg'))==a and sha(directory/(i+'-thumb.jpg'))==b for i,(a,b) in previous.items())
    seen=set(previous)
    hashes={v[0] for v in previous.values()}
    # Confirm every input before modifying any catalogue or image.
    pending=[]
    permanent=root/'institution-permanent/catalog/reviewed_institution_supplement_20261216'
    manifest=json.loads((permanent/'manifest.json').read_text()) if permanent.exists() else None
    if manifest is not None:
        assert len(manifest)==len(entries)
        assert {r['id'] for r in manifest}=={e['id'] for e in entries}
    for e in entries:
        if manifest is not None:
            matches=[m for m in manifest if m['id']==e['id']]
            assert len(matches)==1
            m=matches[0]
            assert all(m.get(k)==v for k,v in e.items())
            assert m['file']==e['id']+'.jpg'
            r=m['source_record']
            p=permanent/m['file']
        else:
            base=root/('supplement-'+str(e['artifact']))
            recs=json.loads((base/'downloaded-pending-review.json').read_text())
            matches=[r for r in recs if r['sha256']==e['sha256']]
            assert len(matches)==1
            r=matches[0]
            p=base/r['file']
        assert r['source_page']==e['source'] and r['author']==e['author'] and r['license']==e['license'], e['id']
        assert (r['width'],r['height'])==(e['width'],e['height'])
        assert r['id']==(GROUPS[e['group']][3] if e['group'] in GROUPS else e['group'])
        assert re.fullmatch(r'b\d{3,5}-v\d{1,3}',e['id']) and e['id'] not in seen
        assert re.fullmatch(r'quarantine/[A-Za-z0-9-]+\.jpg',r['file'])
        assert e['sha256'] not in hashes
        assert sha(p)==e['sha256']
        with Image.open(p) as im:
            im.load()
            assert im.format=='JPEG' and im.size==(e['width'],e['height'])
            assert min(im.size)>=1080 and max(im.size)>=1920
        assert r.get('license_url') and r.get('author')
        seen.add(e['id']);hashes.add(e['sha256'])
        pending.append((e,r,p))
    for e,r,p in pending:
        gid=e['group']; ident=e['id']
        if gid not in groups:
            name,country,aliases,_=GROUPS[gid]
            groups[gid]=dict(id=gid,name=name,country=country,category='place',aliases=aliases,variants=[],legacy=[])
            rows.append(groups[gid])
        assert len(groups[gid]['variants'])<3
        dest=directory/(ident+'.jpg');thumb=directory/(ident+'-thumb.jpg')
        assert not dest.exists() and not thumb.exists()
        dest.write_bytes(p.read_bytes())
        with Image.open(p) as im:
            t=ImageOps.exif_transpose(im).convert('RGB');t.thumbnail((640,640),Image.Resampling.LANCZOS)
            t.save(thumb,'JPEG',quality=85,optimize=True)
        assert sha(dest)==e['sha256']
        groups[gid]['variants'].append(dict(id=ident,asset=True,width=e['width'],height=e['height'],kind='general',author=e['author'],license=e['license'],licenseUrl=r['license_url'],source=e['source'],date=r.get('date',''),reviewRequired=False,quality='reviewed-supplement',sha256=sha(dest),thumbSha256=sha(thumb),editorialCompositionVerified=True,sourceMetadataPassed=True,historicalOnly=e['historicalOnly'],illustrativeOnly=e['illustrativeOnly']))
    assert len(rows)==41 and sum(len(g['variants']) for g in rows)==44
    assert all(sha(directory/(i+'.jpg'))==a and sha(directory/(i+'-thumb.jpg'))==b for i,(a,b) in previous.items())
    report=dict(baseline=38,added=6,total=44,groups=41,preserved_files=76,originals_verified=True,permanent_archive=manifest is not None,apk_built=False,ids=[e['id'] for e in entries])
    (root/'institution-supplement-result.json').write_text(json.dumps(report,indent=2))
    print('Institution supplement verified:',report,flush=True)
    return report
