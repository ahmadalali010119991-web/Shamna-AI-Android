"""Propose source-preserving portrait crops; never infer identity or approve automatically."""
import argparse,collections,hashlib,json,pathlib
from PIL import Image,ImageOps,ImageDraw,ImageEnhance
import cv2,numpy as np
from solo_catalog import load_screen,VISUAL_MULTI,VISUAL_UNCERTAIN

def propose(im,detector,screen):
    w,h=im.size
    scale=min(1.,1400/max(w,h))
    gray=np.array(im.convert('L').resize((round(w*scale),round(h*scale))))
    faces=detector.detectMultiScale(gray,scaleFactor=1.1,minNeighbors=5,minSize=(42,42))
    # Do not choose among several faces or infer who is depicted.
    if len(faces)!=1:return None
    x,y,fw,fh=[float(t)/scale for t in faces[0]]
    cx=x+fw/2
    for ch in sorted({1920,min(2400,h),h}):
        if ch<1920 or ch>h:continue
        for cw in (round(ch*9/16),round(ch*2/3),round(ch*3/4)):
            if cw<1080 or cw>w:continue
            for top_fraction in (.19,.25,.32):
                left=round(max(0,min(w-cw,cx-cw/2)))
                top=round(max(0,min(h-ch,y-ch*top_fraction)))
                box=(left,top,left+cw,top+ch)
                if box==(0,0,w,h):continue
                crop=im.crop(box)
                if screen(crop):continue
                # Gentle photographic adjustment, without replacing people or inventing pixels.
                return box,ImageEnhance.Sharpness(ImageEnhance.Contrast(crop).enhance(1.03)).enhance(1.08)
    return None

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--catalog',type=pathlib.Path,required=True)
    p.add_argument('--photos',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    p.add_argument('--skip-reviewed',type=pathlib.Path)
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    data=json.loads(a.catalog.read_text())
    screen=load_screen();detector=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
    ids=set(VISUAL_MULTI+VISUAL_UNCERTAIN);results=[];stats=collections.Counter()
    if a.skip_reviewed:
        previous=json.loads(a.skip_reviewed.read_text())
        ids.difference_update(previous['originalIds'])
    considered_ids=[]
    for g in data['groups']:
        for v in g['variants']+g['legacy']:
            if v['id'] not in ids or v.get('quarantined'):continue
            stats['considered']+=1;considered_ids.append(v['id'])
            if not v.get('source') or not v.get('license'):stats['missing source']+=1;continue
            original=a.photos/(v['id']+'.jpg')
            try:
                with Image.open(original) as src:
                    im=ImageOps.exif_transpose(src).convert('RGB')
                    candidate=propose(im,detector,screen)
                if candidate is None:stats['no safe high-resolution crop']+=1;continue
                box,crop=candidate
                ident=v['id']+'-crop-review'
                crop.save(a.out/(ident+'.jpg'),quality=95)
                thumb=ImageOps.contain(crop,(264,210))
                thumb.save(a.out/(ident+'-thumb.jpg'),quality=92)
                results.append(dict(id=ident,personId=g['id'],originalId=v['id'],source=v['source'],license=v['license'],licenseUrl=v.get('licenseUrl'),author=v.get('author'),originalSha256=hashlib.sha256(original.read_bytes()).hexdigest(),crop=list(box),width=crop.width,height=crop.height,derivative=True,synthetic=False,editorialSoloVerified=False,reviewRequired=True,status='pending editorial review',editDescription='Source-preserving crop, modest contrast and sharpness; no generated pixels'))
                stats['proposed']+=1
            except Exception as e:
                stats['processing error']+=1;print(v['id'],str(e)[:160],flush=True)
    for off in range(0,len(results),8):
        batch=results[off:off+8];board=Image.new('RGB',(1120,((len(batch)+1)//2)*240),'white');draw=ImageDraw.Draw(board)
        for i,v in enumerate(batch):
            x,y=(i%2)*560,(i//2)*240
            for j,p in enumerate((a.photos/(v['originalId']+'-thumb.jpg'),a.out/(v['id']+'-thumb.jpg'))):
                with Image.open(p) as im:
                    t=ImageOps.contain(im.convert('RGB'),(264,210));board.paste(t,(x+j*280+(280-t.width)//2,y+4))
            draw.text((x+8,y+220),v['originalId']+' original / proposed crop',fill='black')
        board.save(a.out/f'comparison-{off//8+1:02}.jpg',quality=92)
    (a.out/'crop-review.json').write_text(json.dumps(dict(stats=dict(stats),originalIds=considered_ids,candidates=results,automaticApproval=False),ensure_ascii=False,indent=2))
    print(dict(stats),flush=True)
if __name__=='__main__':main()
