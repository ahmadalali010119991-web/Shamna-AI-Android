"""Exact public OPCW photo archive. No search API or fabricated image data.

The source page must independently establish the subject, original file, author
and license. Native-pixel crops are proposals only; independent editorial review
and full-library duplicate checks remain mandatory before promotion.
"""
import argparse,collections,hashlib,io,json,pathlib,re,time,urllib.parse,urllib.robotparser
import requests,cv2
from bs4 import BeautifulSoup
from PIL import Image,ImageOps,ImageDraw
from solo_catalog import load_screen
from propose_solo_crops import propose

PREFIX='Caretaker Minister of Foreign Affairs and Expatriates of Syria addresses EC-108'
IDS=('54366265887','54366265922','54366265997','54367136706','54367136781','54367136856','54367136871','54367140001','54367343724','54367343799','54367369038','54367369048','54367369148','54367538575')
COMMONS='https://commons.wikimedia.org/wiki/File:'
AGENT='MidanStudio/1.0 (licensed editorial archive review; https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
def sha(b):return hashlib.sha256(b).hexdigest()
def norm(s):return ' '.join(s.casefold().replace('_',' ').split())
def safe(url,host):
    try:
        p=urllib.parse.urlsplit(url)
        return p.scheme=='https' and p.hostname==host and p.port in (None,443) and not p.username and not p.password
    except ValueError:return False
def parse(soup,page,ident):
    # File-description table: not generic page metadata or navigation text.
    body=soup.select_one('.mw-filepage-content') or soup.select_one('#mw-content-text')
    if body is None:raise ValueError('file description unavailable')
    info=body.select_one('table.fileinfotpl-type-information') or body.select_one('table.fileinfotpl-type-photograph')
    if info is None:
        # Some Commons templates put the fields in a standard infobox.
        field=body.select_one('#fileinfotpl_desc')
        info=field.find_parent('table') if field else None
    if info is None:raise ValueError('file information table missing')
    def field(key):
        e=info.select_one('#fileinfotpl_'+key)
        if e is None:return ''
        td=e.find_next_sibling('td')
        return td.get_text(' ',strip=True) if td else ''
    caption=field('desc');author=field('aut')
    if 'asaad al-shaibani' not in norm(caption) or 'addresses' not in norm(caption):raise ValueError('subject not established by original caption')
    if not re.search(r'\bOPCW\b',author,re.I):raise ValueError('source author not established')
    links=[a.get('href','') for a in info.find_all('a',href=True)]
    original_page=next((urllib.parse.urljoin(page,u) for u in links if re.search(r'(?:^|/)photos/(?:opcw|58847429(?:%40|@)N05)/'+ident+r'(?:/|$)',urllib.parse.urlsplit(u).path,re.I) and urllib.parse.urlsplit(u).hostname in ('flickr.com','www.flickr.com')),'')
    if not original_page:raise ValueError('exact official source photo not linked')
    # Only the actual file's license block, not the general site license.
    # Commons may place the machine-readable .licensetpl marker in a
    # nested span, with the human-visible license link in the enclosing table.
    # Require the exact BY 2.0 URL AND explicit file-level license label.
    license_url=''
    for box in body.select('.licensetpl, .licensetpl_wrapper, table.licensetpl'):
        scopes=[box]
        parent=box.find_parent('table')
        if parent is not None and parent!=info:scopes.append(parent)
        for scope in scopes:
            label=norm(scope.get_text(' ',strip=True))
            if not ('cc by 2.0' in label or 'creative commons attribution 2.0' in label):continue
            for link in scope.select('a[href]'):
                u=urllib.parse.urljoin(page,link['href'])
                if re.fullmatch(r'https?://creativecommons\.org/licenses/by/2\.0/?',u):
                    license_url=u;break
            if license_url:break
        if license_url:break
    if not license_url:
        # The independent Flickr review links this particular file to the
        # exact uploader/photo identifier and records the granted license.
        for table in body.find_all('table'):
            label=norm(table.get_text(' ',strip=True))
            if len(label)>3500 or 'confirmed to be licensed' not in label or 'cc-by-2.0' not in label or 'flickreviewr' not in label:continue
            links=[urllib.parse.urljoin(page,x['href']) for x in table.select('a[href]')]
            if any(urllib.parse.urlsplit(u).hostname in ('flickr.com','www.flickr.com') and re.search(r'/photos/(?:opcw|58847429(?:%40|@)N05)/'+ident+r'(?:/|$)',urllib.parse.urlsplit(u).path,re.I) for u in links):
                license_url='https://creativecommons.org/licenses/by/2.0/';break
    if not license_url:raise ValueError('file CC BY 2.0 not established')
    full=soup.select_one('.fullImageLink a[href]')
    if full is None:raise ValueError('published original image link missing')
    url=urllib.parse.urljoin(page,full['href'])
    title=PREFIX+' ('+ident+').jpg'
    if not safe(url,'upload.wikimedia.org') or not urllib.parse.urlsplit(url).path.startswith('/wikipedia/commons/') or norm(urllib.parse.unquote(urllib.parse.urlsplit(url).path.rsplit('/',1)[-1]))!=norm(title):
        raise ValueError('original file URL does not match exact file title')
    return dict(source=page,originalPage=original_page,originalUrl=url,sourceCaption=caption,author=author,license='CC BY 2.0',licenseUrl='https://creativecommons.org/licenses/by/2.0/',sourceEvidence='exact original source photo and file-level license')
class Pause(Exception):pass
class Fetcher:
    def __init__(self):
        self.s=requests.Session();self.s.headers['User-Agent']=AGENT
        self.rules={};self.deadline=time.monotonic()+360
    def get(self,url,host,cap):
        if time.monotonic()>=self.deadline:raise Pause('bounded archive budget')
        if not safe(url,host):raise ValueError('unexpected host')
        if host not in self.rules:
            r=self.s.get('https://'+host+'/robots.txt',timeout=12,allow_redirects=False)
            if r.status_code in (429,503):raise Pause('source robots temporarily unavailable')
            rp=urllib.robotparser.RobotFileParser()
            if r.status_code==200:rp.parse(r.text.splitlines())
            elif r.status_code==404:rp.parse([])
            else:raise ValueError('robots permission unknown')
            self.rules[host]=rp
        rp=self.rules[host]
        if not rp.can_fetch(AGENT,url):raise ValueError('robots excludes path')
        time.sleep(max(1.5,rp.crawl_delay(AGENT) or rp.crawl_delay('*') or 0))
        with self.s.get(url,timeout=(8,25),stream=True,allow_redirects=False) as r:
            if r.status_code in (429,503):raise Pause('HTTP '+str(r.status_code)+'; Retry-After '+str(r.headers.get('Retry-After')))
            if r.status_code!=200:raise ValueError('HTTP '+str(r.status_code))
            b=bytearray()
            for chunk in r.iter_content(65536):
                b.extend(chunk)
                if len(b)>cap:raise ValueError('byte cap')
            return bytes(b)
def main():
    p=argparse.ArgumentParser();p.add_argument('--out',type=pathlib.Path,required=True);p.add_argument('--coverage',type=pathlib.Path,required=True);a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    cov={r['id']:r for r in json.loads(a.coverage.read_text())}
    assert len(cov)==148
    if cov['p002']['missing']==0:raise SystemExit('Target already complete')
    known={norm(urllib.parse.unquote(v.get('source',''))) for v in cov['p002']['photos']}
    f=Fetcher();screen=load_screen();detector=cv2.CascadeClassifier(cv2.data.haarcascades+'haarcascade_frontalface_default.xml')
    rows=[];held=[];digests=set()
    for ident in IDS:
        page=COMMONS+urllib.parse.quote((PREFIX+' ('+ident+').jpg').replace(' ','_'),safe=':()')
        if norm(urllib.parse.unquote(page)) in known:continue
        try:
            meta=parse(BeautifulSoup(f.get(page,'commons.wikimedia.org',5_000_000),'html.parser'),page,ident)
            raw=f.get(meta['originalUrl'],'upload.wikimedia.org',30_000_000);digest=sha(raw)
            if digest in digests:raise ValueError('duplicate original bytes')
            digests.add(digest)
            with Image.open(io.BytesIO(raw)) as im:
                if im.width*im.height>60_000_000:raise ValueError('pixel cap')
                im=ImageOps.exif_transpose(im).convert('RGB')
            reason=screen(im,'general');crop=None
            if reason:
                if reason not in ('subject too distant','no reliable face framing'):raise ValueError('unchanged composition gate: '+str(reason))
                candidate=propose(im,detector,lambda v:screen(v,'general'))
                if candidate is None:raise ValueError('no safe native single-person crop: '+str(reason))
                crop,im=candidate
            im.thumbnail((3200,3200),Image.Resampling.LANCZOS)
            if screen(im,'general'):raise ValueError('unchanged gate after packaging')
            key='p002-opcw-'+ident
            (a.out/(key+'-original.jpg')).write_bytes(raw)
            full=a.out/(key+'.jpg');thumb=a.out/(key+'-thumb.jpg')
            im.save(full,quality=92,optimize=True);ImageOps.contain(im,(720,720)).save(thumb,quality=90)
            rows.append(dict(meta,id=key,personId='p002',originalSha256=digest,sha256=sha(full.read_bytes()),thumbSha256=sha(thumb.read_bytes()),width=im.width,height=im.height,crop=list(crop) if crop else None,derivative=bool(crop),synthetic=False,sourceMetadataPassed=True,editorialCompositionVerified=False,reviewRequired=True,approved=False))
        except Pause as e:
            held.append(dict(source=page,reason=str(e)));break
        except Exception as e:held.append(dict(source=page,reason=str(e)[:180]))
    for off in range(0,len(rows),4):
        board=Image.new('RGB',(1440,1480),'white');draw=ImageDraw.Draw(board)
        for i,row in enumerate(rows[off:off+4]):
            with Image.open(a.out/(row['id']+'-thumb.jpg')) as im:
                x,y=i%2*720,i//2*740;board.paste(im,(x+(720-im.width)//2,y));draw.text((x+10,y+718),row['id'],fill='black')
        board.save(a.out/('review-%02d.jpg'%(off//4+1)),quality=92)
    result=dict(exactArchiveFiles=len(IDS),nativeCandidates=len(rows),approvedNewPhotos=0,held=held,records=rows)
    (a.out/'report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps({k:v for k,v in result.items() if k not in ('records','held')}),flush=True)
    print('Holds:',dict(collections.Counter(v['reason'] for v in held)),flush=True)
if __name__=='__main__':main()
