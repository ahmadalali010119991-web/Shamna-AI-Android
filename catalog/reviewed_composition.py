"""Merge only explicit, byte-bound visual composition decisions.

Source attribution and file rights are independently checked by the current
audit. A composition decision is not a facial identity determination.
"""
import hashlib,json,pathlib
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parents[1]
def merge(report,photos,ledger=None):
    ledger=ledger or ROOT/'catalog/full_size_composition_187.json'
    rows={r['id']:r for r in json.loads(ledger.read_text())['approved']}
    count=0
    for g in report['groups']:
        for v in g['variants']:
            d=rows.get(v['id'])
            if not d or d['personId']!=g['id']:continue
            if v.get('sourceMetadataPassed') is not True or any(v.get(k) for k in ('soloExcluded','quarantined','synthetic')):continue
            if any(v.get(k)!=d[k] for k in ('source','license','width','height')):continue
            full=photos/(v['id']+'.jpg');thumb=photos/(v['id']+'-thumb.jpg')
            if not full.is_file() or not thumb.is_file():continue
            if any(hashlib.sha256(p.read_bytes()).hexdigest()!=d[k] for p,k in [(full,'sha256'),(thumb,'thumbSha256')]):continue
            with Image.open(full) as im:
                if im.size!=(d['width'],d['height']) or min(im.size)<1080 or max(im.size)<1920:continue
                im.load()
            with Image.open(thumb) as im:im.verify()
            v.update(sha256=d['sha256'],thumbSha256=d['thumbSha256'],editorialCompositionVerified=True,editorialIdentityConfirmed=False,compositionReview='individually opened full-frame original; exact reviewed file and thumbnail digests; no facial identification')
            count+=1
    return count
