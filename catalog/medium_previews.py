"""Attach independent medium-resolution previews to otherwise empty groups.
These do not fill any strict slot and never enable automatic selection.
"""
import hashlib,json,pathlib
from PIL import Image
from solo_catalog import VISUAL_MULTI,VISUAL_UNCERTAIN,SOURCE_EXCLUDED
ROOT=pathlib.Path(__file__).resolve().parents[1]
def attach_medium_previews(report,photos,screen,selection=None,audit=None):
    if selection is None:
        selection=ROOT/'catalog/medium_review_selection.json'
    if audit is None:
        audit=ROOT/'medium-audit/medium-review.json'
    for g in report['groups']:g.pop('mediumPreviews',None)
    if not selection.is_file() or not audit.is_file():return 0
    rows={r['id']:r for r in json.loads(audit.read_text())['candidates']}
    approved=json.loads(selection.read_text())['approved']
    blocked=set(VISUAL_MULTI+VISUAL_UNCERTAIN)|set(SOURCE_EXCLUDED)
    active_sources={v.get('source') for g in report['groups'] for v in g['variants']}
    added=0
    for d in approved:
        ident=d['id'];r=rows.get(ident)
        if ident in blocked or not r or r.get('sourceMetadataPassed') is not True:continue
        if any(r.get(k)!=d.get(k) for k in ('id','personId','source','sha256')):continue
        if r['source'] in active_sources:continue
        group=next((g for g in report['groups'] if g['id']==d['personId']),None)
        if not group or group['variants']:continue
        v=next((v for v in group['legacy'] if v['id']==ident),None)
        if not v or any(v.get(k) for k in ('quarantined','soloExcluded','reviewDecision')) or v.get('source')!=r['source'] or v.get('license')!=r['license']:continue
        p=photos/(ident+'.jpg');thumb=photos/(ident+'-thumb.jpg')
        if not p.is_file() or not thumb.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=r['sha256']:continue
        with Image.open(p) as im:
            if im.size!=(r['width'],r['height']) or screen(im.convert('RGB'),'formal',min_short=720,min_long=1080):continue
            if min(im.size)>=1080 and max(im.size)>=1920:continue
        with Image.open(thumb) as im:im.verify()
        preview=dict(id=ident,asset=True,source=r['source'],license=r['license'],licenseUrl=r.get('licenseUrl'),author=r.get('author'),width=r['width'],height=r['height'],qualityTier='native-medium-720',mediumPreview=True,reviewRequired=True,sourceMetadataPassed=True,editorialCompositionVerified=True,editorialIdentityConfirmed=False)
        group.setdefault('mediumPreviews',[]).append(preview)
        added+=1
    return added
