"""Bulk offline native-resolution crop proposals from previously rejected source photos.

Do not identify a detected person by face. All face regions are anonymous
geometry. Each proposal stays outside the production catalog, pending explicit
source attribution, rights and full-size editorial review.
"""
import argparse,collections,hashlib,json,pathlib,re
import cv2,numpy as np
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen,SOURCE_EXCLUDED
ROOT=pathlib.Path(__file__).resolve().parents[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def boxes_for(im,detector):
    w,h=im.size
    scale=min(1.,1400/max(w,h))
    gray=np.array(im.convert('L').resize((round(w*scale),round(h*scale))))
    return sorted([tuple(float(v)/scale for v in f) for f in detector.detectMultiScale(gray,scaleFactor=1.1,minNeighbors=5,minSize=(36,36))],key=lambda f:f[0]+f[2]/2)
def proposal(im,faces,index,screen):
    w,h=im.size
    x,y,fw,fh=faces[index]
    # Native-sized boxes only; never invent or upscale any image content.
    # Place the target region fully inside and every other detected region
    # completely outside the crop, with a margin for visible body parts.
    candidates=[]
    for ch in sorted({1920,min(2160,h),min(2400,h)}):
        if ch>h:continue
        for cw in (round(ch*9/16),round(ch*2/3),round(ch*3/4)):
            if cw<1080 or cw>w:continue
            for top_frac in (.10,.19,.28):
                top=round(max(0,min(h-ch,y-ch*top_frac)))
                if top>y or top+ch<y+fh:continue
                for center_frac in (.5,.38,.62):
                    left=round(max(0,min(w-cw,x+fw/2-cw*center_frac)))
                    right=left+cw;bottom=top+ch
                    if not(left<=x and right>=x+fw):continue
                    overlaps=False
                    for j,(ox,oy,ow,oh) in enumerate(faces):
                        if j==index:continue
                        if left<ox+ow*1.35 and right>ox-ow*.35 and top<oy+oh*1.35 and bottom>oy-oh*.35:
                            overlaps=True;break
                    if overlaps:continue
                    box=(left,top,right,bottom)
                    if box==(0,0,w,h):continue
                    candidates.append((abs((x+fw/2-left)/cw-.5)+abs((y-top)/ch-.18),box))
    seen=set()
    for _,box in sorted(candidates):
        if box in seen:continue
        seen.add(box)
        # Limit the more expensive verification to the best geometric boxes.
        if len(seen)>8:break
        crop=im.crop(box)
        if not screen(crop,'formal'):return box,crop
    return None

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    p.add_argument('--target',type=int,default=100)
    a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    report=json.loads(a.catalog.read_text())
    seed={e['id']:e for e in json.loads((ROOT/'catalog/seed.json').read_text())}
    detector=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
    screen=load_screen();stats=collections.Counter();records=[]
    groups=sorted(report['groups'],key=lambda g:(seed[g['id']]['country']!='سورية',len(g['variants']),g['id']))
    pool=[]
    for g in groups:
        if len(g['variants'])>=5:continue
        for v in g['legacy']:
            if v.get('quarantined') or v.get('reviewDecision')=='quarantine' or v['id'] in SOURCE_EXCLUDED:continue
            reason=v.get('soloScreen','')
            if reason not in ('multiple people','visual review: additional visible person','visual review: uncertain edge/background'):continue
            if not v.get('source') or not v.get('license'):continue
            if min(v.get('width',0),v.get('height',0))<1080 or max(v.get('width',0),v.get('height',0))<1920:continue
            if any(other.get('source')==v['source'] for other in g['variants']):continue
            pool.append((g,v))
    stats['eligible archived originals']=len(pool)
    # Interleave people across their archived photos, rather than consuming
    # the whole allowance on one well-covered politician.
    by_person=collections.defaultdict(list)
    for g,v in pool:by_person[g['id']].append((g,v))
    ordered=[]
    while any(by_person.values()):
        for g in groups:
            if by_person[g['id']]:ordered.append(by_person[g['id']].pop(0))
    signatures=set()
    for g,v in ordered:
        if len(records)>=max(1,min(100,a.target)):break
        stats['originals examined']+=1
        original=a.photos/(v['id']+'.jpg')
        try:
            with Image.open(original) as src:
                im=ImageOps.exif_transpose(src).convert('RGB')
            if im.size!=(v['width'],v['height']):raise ValueError('dimension mismatch')
            faces=boxes_for(im,detector)
            # Single detected frontal regions have already been the focus of
            # earlier recovery jobs. This path targets two or more regions.
            if not 2<=len(faces)<=8:
                stats['not a bounded multi-region frame']+=1;continue
            original_sha=sha(original)
            for i in range(len(faces)):
                if len(records)>=max(1,min(100,a.target)):break
                result=proposal(im,faces,i,screen)
                if not result:continue
                box,crop=result
                digest=hashlib.sha256(crop.resize((128,128)).tobytes()).hexdigest()
                if digest in signatures:continue
                signatures.add(digest)
                ident=v['id']+'-bulk-region-'+str(i+1)
                full=a.out/(ident+'.jpg');thumb=a.out/(ident+'-thumb.jpg')
                crop.save(full,quality=94)
                ImageOps.contain(crop,(320,320)).save(thumb,quality=90)
                # Show the exact crop region in the original; no suggested
                # identity. Source caption must establish who is depicted.
                annotated=im.copy();draw=ImageDraw.Draw(annotated)
                draw.rectangle(box,outline='yellow',width=max(4,im.width//200))
                board=Image.new('RGB',(960,440),'white')
                for j,img in enumerate((annotated,crop)):
                    t=ImageOps.contain(img,(460,400))
                    board.paste(t,(j*480+(480-t.width)//2,0))
                ImageDraw.Draw(board).text((8,414),ident+' / anonymous region / attribution pending',fill='black')
                board.save(a.out/(ident+'-comparison.jpg'),quality=92)
                records.append(dict(id=ident,originalId=v['id'],intendedPersonId=g['id'],source=v['source'],license=v['license'],licenseUrl=v.get('licenseUrl'),author=v.get('author'),sourceDescription=v.get('description',''),crop=list(box),width=crop.width,height=crop.height,originalSha256=original_sha,sha256=sha(full),thumbSha256=sha(thumb),anonymousRegion=i+1,detectedRegions=len(faces),sourceMetadataPassed=False,editorialCompositionVerified=False,editorialIdentityConfirmed=False,galleryApproved=False,reviewRequired=True,synthetic=False,derivative=True))
                stats['isolated geometry proposals']+=1
            if not any(r['originalId']==v['id'] for r in records):stats['no safe native crop']+=1
        except Exception as ex:
            stats['processing error']+=1
            print(v['id'],str(ex)[:140],flush=True)
    result=dict(stats=dict(stats),target=100,proposals=len(records),distinctOriginals=len({r['originalId'] for r in records}),peopleRepresented=len({r['intendedPersonId'] for r in records}),remainingProposalShortfall=max(0,100-len(records)),automaticApproval=False,candidates=records)
    (a.out/'bulk-crop-report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print({k:v for k,v in result.items() if k!='candidates'},flush=True)
if __name__=='__main__':main()
