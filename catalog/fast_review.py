"""Development-only visual triage. No facial identification or automatic approvals."""
import re, time
import cv2
import numpy as np
from PIL import Image, ImageOps

cv2.setNumThreads(1)
FRONT=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
PROFILE=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_profileface.xml')
assert not FRONT.empty() and not PROFILE.empty()


SYRIAN_CORE={'b001','b002','b003','b004','sy-assembly','sy-government','b016','b017','b018','b019','b021','b025'}
SYRIAN_EXT={f'X{i:03d}' for i in range(1,38)}
def place_flags(row):
    """Metadata consistency only. An absent or conflicting location is a hold, not a proof."""
    ident=row['id']
    if ident.startswith('p'):return []
    title=row.get('title','').replace('_',' ').casefold()
    desc=row.get('description','').casefold()
    hay=title+' '+desc
    flags=[]
    if ident.startswith('gov-') or ident in SYRIAN_CORE or ident in SYRIAN_EXT:
        syr=bool(re.search(r'\b(syria|syrian|damascus|aleppo|idlib|homs|hama|latakia|lattakia|tartus|daraa|deir ez|raqqa|hasakah|suwayda|quneitra|baniyas|tabqa)\b|سوري|دمشق|حلب|إدلب|حمص|حماة|اللاذقية|طرطوس|درعا|الرقة|الحسكة|السويداء|القنيطرة',hay))
        if not syr:flags.append('syrian_location_unconfirmed')
        if ident.startswith('gov-') and not re.search(r'governorat|governor.s office|provincial council|محافظ[ةه]|مبنى المحافظة',hay):
            flags.append('governorate_headquarters_unconfirmed')
    if re.search(r'\b(interior|shopping|memorial|dome|tower|opposite|street scene|signboard|map)\b',title):
        flags.append('possible_nonrepresentative_view')
    return flags

def triage(im, row):
    start=time.perf_counter()
    im=ImageOps.exif_transpose(im)
    w,h=im.size
    small=im.convert('L');small.thumbnail((800,800),Image.Resampling.LANCZOS)
    a=np.asarray(small); ah,aw=a.shape
    sharp=float(cv2.Laplacian(a,cv2.CV_32F).var())
    name=row.get('name_en','').casefold()
    title=row.get('title','').casefold();desc=row.get('description','').casefold()
    words=[t for t in re.findall(r'\w{3,}',name) if t not in {'the','and','bin','building','ministry','headquarters','syria'}]
    coverage=sum(t in title+' '+desc for t in words)/max(1,len(words))
    flags=place_flags(row);front=[];profiles=[]
    portrait=row['id'].startswith('p')
    ow,oh=row.get('width',w),row.get('height',h)
    if min(ow,oh)<1080 or max(ow,oh)<1920: flags.append('resolution')
    if sharp<45:flags.append('possible_blur')
    if coverage<0.7:flags.append('weak_source_name_match')
    if portrait:
        front=list(FRONT.detectMultiScale(a,scaleFactor=1.1,minNeighbors=5,minSize=(24,24)))
        if len(front)==1:
            x,y,fw,fh=map(int,front[0])
            if fh<ah*.105:flags.append('distant_subject')
            if x<aw*.025 or y<ah*.018 or x+fw>aw*.975 or y+fh>ah*.95: flags.append('edge_framing')
            for flip in (False,True):
                b=cv2.flip(a,1) if flip else a
                for px,py,pw,ph in PROFILE.detectMultiScale(b,scaleFactor=1.1,minNeighbors=5,minSize=(24,24)):
                    if flip:px=aw-px-pw
                    overlap=max(0,min(x+fw,px+pw)-max(x,px))*max(0,min(y+fh,py+ph)-max(y,py))
                    if overlap<.35*min(fw*fh,pw*ph): profiles.append(1)
        if len(front)>1 or profiles: flags.append('possible_additional_people')
        if not len(front):flags.append('no_reliable_frontal_face')
        if re.search(r'\b(meets|meeting|with|delegation|handshake|group photo|greeting|bilateral|summit|joint)\b',title):flags.append('group_event_caption')
    high={'resolution','possible_additional_people','no_reliable_frontal_face','weak_source_name_match','distant_subject','syrian_location_unconfirmed','governorate_headquarters_unconfirmed','possible_nonrepresentative_view'}
    priority='low' if high.intersection(flags) else 'medium' if flags else 'high'
    return dict(review_priority=priority,flags=flags,frontal_faces=len(front),profile_warning=bool(profiles),source_name_match=round(coverage,3),sharpness=round(sharp,2),elapsed_ms=round((time.perf_counter()-start)*1000,1),approved=False)
