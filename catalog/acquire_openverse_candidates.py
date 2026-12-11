"""Download public licensed Openverse leads for independent editorial review.

No private endpoints, guessed original URLs, registration bypass or release approval.
A search index license is a lead only: verify original rights before redistribution.
"""
import argparse,collections,hashlib,io,json,pathlib,re,time,urllib.parse,urllib.robotparser
import requests
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen

AGENT='MidanStudio/1.0 (official archive editorial review; https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
MAX_BYTES=30_000_000
def allowed(url):
    try:
        p=urllib.parse.urlsplit(url)
        return (p.scheme=='https' and p.port in (None,443) and not p.username and not p.password
                and bool(re.fullmatch(r'(?:live|farm[0-9]+)\.staticflickr\.com',p.hostname or ''))
                and bool(re.fullmatch(r'/[0-9]+/[0-9]+_[a-zA-Z0-9]+(?:_[a-zA-Z0-9]+)?\.(?:jpg|jpeg|png)',p.path,re.I)))
    except ValueError:return False
def sha(data):return hashlib.sha256(data).hexdigest()
class SourcePaused(Exception):pass
class Fetcher:
    def __init__(self):
        self.session=requests.Session();self.session.headers['User-Agent']=AGENT
        self.rules={};self.paused=set();self.last={};self.deadline=time.monotonic()+360
    def get(self,url):
        if not allowed(url):raise ValueError('unsupported direct source URL; hold for manual review')
        host=urllib.parse.urlsplit(url).hostname
        if host in self.paused:raise SourcePaused('source cooldown')
        if time.monotonic()>=self.deadline:raise SourcePaused('batch deadline')
        if host not in self.rules:
            r=self.session.get('https://'+host+'/robots.txt',timeout=10,allow_redirects=False)
            if r.status_code in (429,503):
                self.paused.add(host);raise SourcePaused('robots cooldown')
            rp=urllib.robotparser.RobotFileParser()
            if r.status_code==200:rp.parse(r.text.splitlines())
            elif r.status_code==404:rp.parse([])
            else:raise ValueError('robots permission unknown')
            self.rules[host]=rp
        rp=self.rules[host]
        if not rp.can_fetch(AGENT,url):raise ValueError('robots excludes asset')
        delay=max(1.5,rp.crawl_delay(AGENT) or rp.crawl_delay('*') or 0)
        time.sleep(max(0,delay-(time.monotonic()-self.last.get(host,0))))
        self.last[host]=time.monotonic()
        with self.session.get(url,timeout=(8,20),stream=True,allow_redirects=False) as r:
            if r.status_code in (429,503):
                self.paused.add(host);raise SourcePaused('HTTP '+str(r.status_code)+'; Retry-After '+str(r.headers.get('Retry-After')))
            if r.status_code!=200:raise ValueError('HTTP '+str(r.status_code))
            if not r.headers.get('Content-Type','').startswith('image/'):raise ValueError('not an image response')
            b=bytearray()
            for chunk in r.iter_content(65536):
                b.extend(chunk)
                if len(b)>MAX_BYTES:raise ValueError('image exceeds byte cap')
            return bytes(b)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--leads',type=pathlib.Path,required=True)
    p.add_argument('--coverage',type=pathlib.Path,required=True)
    p.add_argument('--out',type=pathlib.Path,required=True)
    p.add_argument('--budget',type=int,default=80)
    a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    coverage={r['id']:r for r in json.loads(a.coverage.read_text())}
    leads=json.loads(a.leads.read_text())['leads']
    assert len(coverage)==148
    f=Fetcher();screen=load_screen();seen=set();rows=[];held=[];attempts=0
    queues=collections.defaultdict(list)
    for row in leads:
        pid=row.get('personId')
        if pid not in coverage or coverage[pid]['missing']==0:continue
        if row.get('license') not in ('cc0','pdm','by','by-sa'):continue
        if row.get('status')!='unverified-source-lead':continue
        queues[pid].append(row)
    for roundno in range(max((len(q) for q in queues.values()),default=0)):
        for pid,q in sorted(queues.items(),key=lambda x:(-coverage[x[0]]['missing'],x[0])):
            if roundno>=len(q) or attempts>=min(100,a.budget):continue
            row=q[roundno];url=row.get('imageUrl','')
            if not allowed(url):
                held.append(dict(personId=pid,source=row.get('originalPage'),reason='unsupported public direct image host'))
                continue
            if time.monotonic()>=f.deadline:break
            attempts+=1
            try:
                raw=f.get(url);digest=sha(raw)
                if digest in seen:raise ValueError('duplicate file')
                with Image.open(io.BytesIO(raw)) as im:
                    if im.width*im.height>60_000_000:raise ValueError('pixel cap')
                    im=ImageOps.exif_transpose(im).convert('RGB')
                if min(im.size)<1080 or max(im.size)<1920:raise ValueError('native resolution below unchanged release threshold')
                reason=screen(im,'general')
                if reason:raise ValueError('unchanged composition screen: '+str(reason))
                seen.add(digest);ident=pid+'-ov-'+digest[:16]
                original=a.out/(ident+'-original.jpg');original.write_bytes(raw)
                full=a.out/(ident+'.jpg');im.save(full,quality=92,optimize=True)
                thumb=a.out/(ident+'-thumb.jpg');ImageOps.contain(im,(720,720)).save(thumb,quality=90)
                rows.append(dict(row,id=ident,originalSha256=digest,sha256=sha(full.read_bytes()),thumbSha256=sha(thumb.read_bytes()),width=im.width,height=im.height,sourceMetadataPassed=False,editorialCompositionVerified=False,reviewRequired=True,approved=False,synthetic=False))
            except Exception as e:
                held.append(dict(personId=pid,source=row.get('originalPage'),reason=str(e)[:160]))
        if attempts>=min(100,a.budget) or time.monotonic()>=f.deadline:break
    for offset in range(0,len(rows),8):
        batch=rows[offset:offset+8]
        board=Image.new('RGB',(1440,((len(batch)+1)//2)*740),'white');draw=ImageDraw.Draw(board)
        for i,row in enumerate(batch):
            with Image.open(a.out/(row['id']+'-thumb.jpg')) as im:
                x,y=i%2*720,i//2*740;board.paste(im,(x+(720-im.width)//2,y));draw.text((x+10,y+718),row['id'],fill='black')
        board.save(a.out/('review-%02d.jpg'%(offset//8+1)),quality=90)
    result=dict(attempts=attempts,downloadedReviewCandidates=len(rows),approvedNewPhotos=0,held=held,records=rows)
    (a.out/'report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print('Actual native-HD single-person review candidates:',len(rows),'download attempts:',attempts,'approved: 0',flush=True)
    print('Held:',dict(collections.Counter(r['reason'] for r in held)),flush=True)
if __name__=='__main__':main()
