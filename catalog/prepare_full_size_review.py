"""Prepare batches of full-size photographs for editorial inspection.

The exact successful preflight catalog is the selection authority. Each
review record binds the original packaged bytes, thumbnail bytes and source.
Preparing a pack does not approve any image or identify a person visually.
"""
import argparse,hashlib,json,pathlib,shutil
from PIL import Image,ImageOps,ImageDraw

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def select_groups(report,excluded=frozenset()):
    groups=[]
    for g in report['groups']:
        eligible=[v for v in g['variants'] if v['id'] not in excluded and v.get('sourceMetadataPassed') is True
                  and v.get('editorialCompositionVerified') is not True
                  and not v.get('soloExcluded') and not v.get('quarantined')
                  and not v.get('synthetic') and v.get('source') and v.get('license')]
        if eligible:groups.append((g,eligible))
    groups.sort(key=lambda x:(len(x[0]['variants']),x[0]['id']))
    # Round-robin by person, so one well-covered group cannot dominate.
    out=[]
    for slot in range(max((len(vs) for _,vs in groups),default=0)):
        for g,vs in groups:
            if slot<len(vs):out.append((g['id'],vs[slot]))
    return out

def make_pack(report,photos,out,limit,excluded=frozenset()):
    out.mkdir(parents=True,exist_ok=True)
    selected=select_groups(report,excluded)
    rows=[];seen=set();errors=[]
    for gid,v in selected[:limit]:
        ident=v['id']
        if ident in seen:raise ValueError('Duplicate selected ID: '+ident)
        seen.add(ident)
        full=photos/(ident+'.jpg');thumb=photos/(ident+'-thumb.jpg')
        try:
            with Image.open(full) as im:
                im.load()
                if im.size!=(v['width'],v['height']) or min(im.size)<1080 or max(im.size)<1920:raise ValueError('dimension mismatch')
            with Image.open(thumb) as im:im.verify()
            hashes={'sha256':sha(full),'thumbSha256':sha(thumb)}
            if any(v.get(k) and v[k]!=digest for k,digest in hashes.items()):raise ValueError('previously recorded digest mismatch')
            sub=out/('batch-%02d'%(len(rows)//25+1));sub.mkdir(exist_ok=True)
            for p in (full,thumb):shutil.copyfile(p,sub/p.name)
            rows.append(dict(id=ident,personId=gid,source=v['source'],license=v['license'],author=v.get('author'),sourceEvidence=v.get('sourceEvidence'),sourceReview=v.get('sourceReview'),width=v['width'],height=v['height'],batch=sub.name,**hashes,sourceMetadataPassed=True,editorialCompositionVerified=False,editorialIdentityConfirmed=False))
        except (OSError,ValueError,KeyError) as ex:
            errors.append(dict(id=ident,error=str(ex)))
    for start in range(0,len(rows),4):
        # Full frames, not face crops. The full-sized files remain available
        # for inspection of fine details and edges; sheets are navigation aids.
        board=Image.new('RGB',(1440,2040),'white')
        draw=ImageDraw.Draw(board)
        for i,r in enumerate(rows[start:start+4]):
            x,y=(i%2)*720,(i//2)*1020
            with Image.open(out/r['batch']/(r['id']+'.jpg')) as im:
                preview=ImageOps.contain(im.convert('RGB'),(700,980))
                board.paste(preview,(x+(720-preview.width)//2,y+5))
            draw.text((x+12,y+990),r['id']+' | '+str(r['width'])+' x '+str(r['height']),fill='black')
        board.save(out/('review-%02d.jpg'%(start//4+1)),quality=93)
    result=dict(totalPending=len(selected),prepared=len(rows),people=len({r['personId'] for r in rows}),errors=errors,automaticApproval=False,records=rows)
    (out/'full-size-review-index.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    return result

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    p.add_argument('--limit',type=int,default=100)
    p.add_argument('--exclude-review-ledger',type=pathlib.Path,action='append',default=[])
    a=p.parse_args()
    report=json.loads(a.catalog.read_text())
    excluded=set()
    for ledger in a.exclude_review_ledger:
        data=json.loads(ledger.read_text())
        ids=[r['id'] for r in data['approved']+data.get('holds',[])]
        if len(ids)!=len(set(ids)):raise ValueError('Duplicate decisions in '+str(ledger))
        excluded.update(ids)
    result=make_pack(report,a.photos,a.out,max(1,min(200,a.limit)),excluded)
    assert not any(r['id'] in excluded for r in result['records'])
    print('Previously decided IDs excluded:',len(excluded),flush=True)
    print({k:v for k,v in result.items() if k!='records'},flush=True)
    if result['errors']:raise SystemExit('Review pack has invalid assets')
if __name__=='__main__':main()
