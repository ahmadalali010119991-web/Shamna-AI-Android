"""Independent official archives; collect exact-caption candidates, never auto-approve.
Development-time only. Source permission, actual pixels and independent review remain mandatory.
"""
import argparse,collections,hashlib,io,json,pathlib,re,time,urllib.parse,urllib.robotparser,unicodedata
import requests
from bs4 import BeautifulSoup
from PIL import Image,ImageOps,ImageDraw

EU='https://audiovisual.ec.europa.eu'
AZ='https://president.az'
UK='https://www.gov.uk'
POLICIES={'eu':EU+'/en/conditions-of-use','az':AZ+'/en/pages/view/site_info/about','uk':UK+'/help/terms-conditions'}
EU_ALBUMS=['P-068684','P-060239','P-041072','P-064618','P-065140','P-068994','P-067999','P-061950','P-068358','P-064770','P-057972','P-070500','P-066003','P-038230']
AZ_ARTICLES=['68548','72112','74602','74723','57672','60227','57458']
ALIASES={'p001':['Ahmad al-Sharaa','Ahmed Hussein al-Sharaa','Ahmed al Sharaa','Ahmad al-Shara’a'],'p002':['Asaad Hassan al-Shaibani','Asaad al-Shaybani','Assad al-Shaibani'],'p026':['Abdullah II','King Abdullah II'],'p027':['Ayman Al Safadi','Ayman al-Safadi'],'p064':['Recep Tayyip Erdogan'],'p117':['Sergueï Lavrov','Sergei Lavrov'],'p057':['Mohamed Ould El-Ghazouani'],'p124':['Subrahmanyam Jaishankar'],'p100':['King Willem-Alexander'],'p123':['Droupadi Murmu']}
HOSTS={'eu':{'audiovisual.ec.europa.eu','ec.europa.eu'},'az':{'president.az','static.president.az'},'uk':{'www.gov.uk','assets.publishing.service.gov.uk'}}
AGENT='MidanStudio/official-archive-review (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
def norm(s):
    s=unicodedata.normalize('NFKD',str(s))
    return ' '.join(re.findall(r'\w+',''.join(c for c in s if not unicodedata.combining(c)).casefold()))
def safe(u,provider):
    p=urllib.parse.urlsplit(u)
    return p.scheme=='https' and p.hostname in HOSTS[provider] and p.port in (None,443) and not p.username and not p.password
class Cooldown(Exception):pass
class Fetcher:
    def __init__(self,provider):
        self.provider=provider;self.session=requests.Session();self.session.headers['User-Agent']=AGENT
        self.rules={};self.deadline=time.monotonic()+540;self.requests=0
    def get(self,url,limit=8_000_000,check=True):
        if time.monotonic()>=self.deadline:raise Cooldown('bounded source budget')
        if not safe(url,self.provider):raise ValueError('unapproved host')
        host=urllib.parse.urlsplit(url).netloc
        if check:
            if host not in self.rules:
                rp=urllib.robotparser.RobotFileParser();r=self.session.get('https://'+host+'/robots.txt',timeout=12,allow_redirects=False)
                if r.status_code in (429,503):raise Cooldown('robots endpoint temporarily unavailable')
                if r.status_code==404:rp.parse([])
                elif r.status_code==200:rp.parse(r.text.splitlines())
                else:raise ValueError('robots permission could not be established')
                self.rules[host]=rp
            if not self.rules[host].can_fetch(AGENT,url):raise ValueError('robots excludes path')
        time.sleep(1.0);self.requests+=1
        with self.session.get(url,timeout=(8,20),stream=True,allow_redirects=False) as r:
            if r.status_code in (429,503):raise Cooldown('HTTP '+str(r.status_code)+'; Retry-After '+str(r.headers.get('Retry-After')))
            if r.status_code!=200:raise ValueError('HTTP '+str(r.status_code))
            b=bytearray()
            for chunk in r.iter_content(65536):
                b.extend(chunk)
                if len(b)>limit:raise ValueError('size cap')
            return bytes(b)
    def soup(self,u):return BeautifulSoup(self.get(u),'html.parser')
def names(p):return [p['title'].split(' (')[0],p['name'],*ALIASES.get(p['id'],[])]
def named(caption,people):
    c=' '+norm(caption)+' '
    return [p['id'] for p in people if any(' '+norm(n)+' ' in c for n in names(p))]
def image_urls(tag,page,provider):
    vals=[tag.get(k,'') for k in ('src','data-src','data-original','data-full','data-large','data-large_image','href')]
    vals.extend(s.strip().split()[0] for s in tag.get('srcset','').split(',') if s.strip())
    out=[]
    for val in vals:
        if not val:continue
        u=urllib.parse.urljoin(page,val)
        if safe(u,provider) and re.search(r'\.(?:jpg|jpeg|png|webp)$',urllib.parse.urlsplit(u).path,re.I) and u not in out:out.append(u)
    return out
def pages_uk(f,people,errors):
    done=set()
    for p in people[:45]:
        try:
            q=urllib.parse.urlencode({'q':'"'+p['title'].split(' (')[0]+'"','count':12,'filter_format':['news_article','speech','press_release']},doseq=True)
            data=json.loads(f.get(UK+'/api/search.json?'+q))
            for item in data.get('results',[]):
                path=item.get('link','')
                if not path.startswith(('/government/news/','/government/speeches/')) or path in done:continue
                done.add(path)
                try:
                    d=json.loads(f.get(UK+'/api/content'+path));details=d.get('details',{});im=details.get('image')
                    if not isinstance(im,dict):continue
                    caption=im.get('caption') or im.get('alt_text') or ''
                    if not caption:continue
                    # Government publication does not prove that the image is government-owned.
                    credit=' '.join(str(im.get(k,'')) for k in ('copyright','credit','attribution','caption'))
                    source=UK+path
                    urls=[im.get('url',''),im.get('high_resolution_url',''),im.get('original_url','')]
                    yield source,caption,credit,[u for u in urls if isinstance(u,str) and safe(u,'uk')],bool(re.search(r'crown copyright|©\s*crown',credit,re.I))
                except Cooldown:raise
                except Exception as e:errors.append({'page':path,'reason':str(e)[:160]})
        except Cooldown:raise
        except Exception as e:errors.append({'person':p['id'],'reason':str(e)[:160]})
def eu_cards(soup,page,album):
    """Match the exact published image asset and its nearest individual heading.
    A gallery title, generic alt text or an adjacent caption cannot establish attribution.
    """
    prefix='/avservices/repository/photo/'
    for heading in soup.find_all(['h2','h3','h4']):
        caption=heading.get_text(' ',strip=True)
        if not caption:continue
        parent=heading.parent
        for depth in range(5):
            if parent is None:break
            # Only a single unique caption heading within the candidate card.
            titles=parent.find_all(['h2','h3','h4'])
            if len(titles)!=1 or titles[0]!=heading:break
            urls=[]
            item_links=[]
            for tag in parent.select('a[href], img[src], img[data-src], img[srcset], source[srcset]'):
                urls.extend(u for u in image_urls(tag,page,'eu') if urllib.parse.urlsplit(u).path.startswith(prefix) and album+'_' in urllib.parse.urlsplit(u).path)
                if tag.name=='a':
                    u=urllib.parse.urljoin(page,tag.get('href',''))
                    if safe(u,'eu') and re.fullmatch(r'/en/media/photo/'+album+r'/\d{2}-\d{2}/?',urllib.parse.urlsplit(u).path):item_links.append(u)
            urls=list(dict.fromkeys(urls));item_links=list(dict.fromkeys(item_links))
            # Different source photo IDs in one card means ambiguous pairing.
            photo_ids={re.search(r'P-\d{6}_\d{2}-\d{2}',urllib.parse.urlsplit(u).path).group(0) for u in urls if re.search(r'P-\d{6}_\d{2}-\d{2}',urllib.parse.urlsplit(u).path)}
            if len(photo_ids)>1:break
            if len(photo_ids)==1 and urls:
                credits=[]
                for x in parent.find_all(['p','span','small','div']):
                    if x.find(['p','span','small','div']):continue
                    t=x.get_text(' ',strip=True)
                    if re.search(r'©\s*European Union\b|copyright\s*:?\s*European Union',t,re.I):credits.append(t)
                credit='; '.join(dict.fromkeys(credits))
                explicit=bool(credit and re.search(r'20\d\d|19\d\d',credit))
                yield (item_links[0] if len(item_links)==1 else page),caption,credit,urls,explicit
                break
            if len(item_links)==1:
                yield item_links[0],caption,'',[],False
                break
            parent=parent.parent
def pages_eu(f,errors):
    for album in EU_ALBUMS:
        page=EU+'/en/media/photo/'+album
        try:
            soup=f.soup(page)
            cards=list(eu_cards(soup,page,album))
            print('EU album',album,'individual cards',len(cards),flush=True)
            if not cards:
                errors.append({'page':page,'reason':'No unambiguous individual caption/image pair found in published markup'})
            yield from cards
        except Cooldown:raise
        except Exception as e:errors.append({'page':page,'reason':str(e)[:160]})
def pages_az(f,errors):
    for ident in AZ_ARTICLES:
        page=AZ+'/en/articles/view/'+ident
        try:
            soup=f.soup(page)
            # Use explicit image captions/alt only, never attach all meeting photos to one person.
            for im in soup.select('img[alt]'):
                caption=im.get('alt','').strip()
                if not caption:continue
                urls=image_urls(im,page,'az')
                if im.parent and im.parent.name=='a':urls+=image_urls(im.parent,page,'az')
                if urls:yield page,caption,'President of the Republic of Azerbaijan official website',list(dict.fromkeys(urls)),False
        except Cooldown:raise
        except Exception as e:errors.append({'page':page,'reason':str(e)[:160]})
def eu_item(f,page,caption):
    soup=f.soup(page)
    # Require explicit per-item EU copyright / license, not a generic site footer.
    # Preserve exact links as published; no guessed high-res URL transformations.
    texts=[]
    for tag in soup.find_all(['p','span','div','li','dd']):
        if tag.find(['p','span','div','li','dd']):continue
        t=tag.get_text(' ',strip=True)
        if re.search(r'©\s*European Union\b|copyright\s*:?\s*European Union',t,re.I):texts.append(t)
    credit='; '.join(dict.fromkeys(texts))[:1000]
    urls=[]
    for tag in soup.select('a[href], img[src], img[data-src]'):
        urls.extend(image_urls(tag,page,'eu'))
    return credit,list(dict.fromkeys(urls)),bool(credit and re.search(r'20\d\d|19\d\d',credit))
def main():
    parser=argparse.ArgumentParser();parser.add_argument('provider',choices=POLICIES);parser.add_argument('--coverage',type=pathlib.Path,required=True);parser.add_argument('--out',type=pathlib.Path,required=True);a=parser.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    seed=json.loads(pathlib.Path('catalog/seed.json').read_text())
    coverage={r['id']:r for r in json.loads(a.coverage.read_text())}
    assert len(seed)==len(coverage)==148
    people=sorted([p for p in seed if coverage[p['id']]['missing']>0],key=lambda p:(p['country']!='سورية',-coverage[p['id']]['missing'],p['id']))
    known_urls={v.get('source') for r in coverage.values() for v in r['photos']}
    f=Fetcher(a.provider);errors=[];held=[];rows=[];seen=set();hashes=set()
    try:
        policy=f.soup(POLICIES[a.provider]).get_text(' ',strip=True)
        policy_ok={'eu':lambda:'CC BY 4.0' in policy,'az':lambda:'Creative Commons Attribution 4.0' in policy,'uk':lambda:'Open Government Licence' in policy}[a.provider]()
        if not policy_ok:raise Cooldown('official reuse policy not confirmed')
        sources=pages_uk(f,people,errors) if a.provider=='uk' else pages_eu(f,errors) if a.provider=='eu' else pages_az(f,errors)
        counts=collections.Counter()
        for page,caption,credit,urls,explicit in sources:
            if len(rows)>=100:break
            matches=named(caption,seed)
            if len(matches)!=1 or matches[0] not in {p['id'] for p in people}:continue
            pid=matches[0];key=(pid,page,norm(caption),tuple(urls))
            if key in seen or counts[pid]>=coverage[pid]['missing']*3 or page in known_urls:continue
            seen.add(key)
            try:
                if a.provider=='eu' and not explicit and re.search(r'/P-\d{6}/\d{2}-\d{2}/?
                if not explicit:
                    held.append(dict(personId=pid,source=page,caption=caption,publishedImageUrls=urls,reason='individual image ownership or permissions need review'))
                    continue
                if re.search(r'all rights reserved|third.party|not for reuse|non.commercial|no derivatives',credit,re.I):raise ValueError('restricted rights')
                # Only exact URLs published by the source, prefer larger files based on real dimensions.
                best=None
                for url in urls[:8]:
                    try:
                        raw=f.get(url,35_000_000)
                        with Image.open(io.BytesIO(raw)) as im:
                            if im.width*im.height>60_000_000 or min(im.size)<1080 or max(im.size)<1920:continue
                            im.load();im=ImageOps.exif_transpose(im).convert('RGB')
                        if best is None or im.width*im.height>best[0].width*best[0].height:best=(im,raw,url)
                    except Cooldown:raise
                    except Exception:continue
                if best is None:raise ValueError('no published native-HD image retrieved')
                im,raw,url=best;digest=hashlib.sha256(raw).hexdigest()
                if digest in hashes:continue
                hashes.add(digest);ident=pid+'-'+a.provider+'-'+digest[:16]
                (a.out/(ident+'-original.jpg')).write_bytes(raw)
                im.save(a.out/(ident+'.jpg'),'JPEG',quality=92,optimize=True)
                t=ImageOps.contain(im,(720,720));t.save(a.out/(ident+'-thumb.jpg'),'JPEG',quality=90)
                rows.append(dict(id=ident,personId=pid,source=page,originalUrl=url,sourceCaption=caption,author=credit,license='CC BY 4.0' if a.provider=='eu' else 'OGL 3.0',licenseUrl=POLICIES[a.provider],width=im.width,height=im.height,originalSha256=digest,sha256=hashlib.sha256((a.out/(ident+'.jpg')).read_bytes()).hexdigest(),sourceMetadataPassed=False,editorialCompositionVerified=False,reviewRequired=True,approved=False,synthetic=False))
                counts[pid]+=1
            except Cooldown:raise
            except Exception as e:held.append(dict(personId=pid,source=page,caption=caption,reason=str(e)[:180]))
    except Cooldown as e:errors.append({'reason':str(e)})
    for off in range(0,len(rows),8):
        batch=rows[off:off+8];board=Image.new('RGB',(1440,((len(batch)+1)//2)*740),'white');draw=ImageDraw.Draw(board)
        for i,row in enumerate(batch):
            with Image.open(a.out/(row['id']+'-thumb.jpg')) as im:
                x,y=i%2*720,i//2*740;board.paste(im,(x+(720-im.width)//2,y));draw.text((x+10,y+718),row['id'],fill='black')
        board.save(a.out/f'review-{off//8+1:02}.jpg',quality=90)
    result=dict(provider=a.provider,requests=f.requests,missing=sum(r['missing'] for r in coverage.values()),matched=len(seen),downloadedReviewCandidates=len(rows),approvedNewPhotos=0,held=held,errors=errors,records=rows)
    (a.out/'report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps({k:v for k,v in result.items() if k not in ('held','records','errors')},ensure_ascii=False),flush=True)
    print('Holds:',dict(collections.Counter(r['reason'] for r in held)),'Errors:',errors[:20],flush=True)
if __name__=='__main__':main()
,urllib.parse.urlsplit(page).path):
                    credit,urls,explicit=eu_item(f,page,caption)
                if not explicit:
                    held.append(dict(personId=pid,source=page,caption=caption,reason='individual image ownership or permissions need review'))
                    continue
                if re.search(r'all rights reserved|third.party|not for reuse|non.commercial|no derivatives',credit,re.I):raise ValueError('restricted rights')
                # Only exact URLs published by the source, prefer larger files based on real dimensions.
                best=None
                for url in urls[:8]:
                    try:
                        raw=f.get(url,35_000_000)
                        with Image.open(io.BytesIO(raw)) as im:
                            if im.width*im.height>60_000_000 or min(im.size)<1080 or max(im.size)<1920:continue
                            im.load();im=ImageOps.exif_transpose(im).convert('RGB')
                        if best is None or im.width*im.height>best[0].width*best[0].height:best=(im,raw,url)
                    except Cooldown:raise
                    except Exception:continue
                if best is None:raise ValueError('no published native-HD image retrieved')
                im,raw,url=best;digest=hashlib.sha256(raw).hexdigest()
                if digest in hashes:continue
                hashes.add(digest);ident=pid+'-'+a.provider+'-'+digest[:16]
                (a.out/(ident+'-original.jpg')).write_bytes(raw)
                im.save(a.out/(ident+'.jpg'),'JPEG',quality=92,optimize=True)
                t=ImageOps.contain(im,(720,720));t.save(a.out/(ident+'-thumb.jpg'),'JPEG',quality=90)
                rows.append(dict(id=ident,personId=pid,source=page,originalUrl=url,sourceCaption=caption,author=credit,license='CC BY 4.0' if a.provider=='eu' else 'OGL 3.0',licenseUrl=POLICIES[a.provider],width=im.width,height=im.height,originalSha256=digest,sha256=hashlib.sha256((a.out/(ident+'.jpg')).read_bytes()).hexdigest(),sourceMetadataPassed=False,editorialCompositionVerified=False,reviewRequired=True,approved=False,synthetic=False))
                counts[pid]+=1
            except Cooldown:raise
            except Exception as e:held.append(dict(personId=pid,source=page,caption=caption,reason=str(e)[:180]))
    except Cooldown as e:errors.append({'reason':str(e)})
    for off in range(0,len(rows),8):
        batch=rows[off:off+8];board=Image.new('RGB',(1440,((len(batch)+1)//2)*740),'white');draw=ImageDraw.Draw(board)
        for i,row in enumerate(batch):
            with Image.open(a.out/(row['id']+'-thumb.jpg')) as im:
                x,y=i%2*720,i//2*740;board.paste(im,(x+(720-im.width)//2,y));draw.text((x+10,y+718),row['id'],fill='black')
        board.save(a.out/f'review-{off//8+1:02}.jpg',quality=90)
    result=dict(provider=a.provider,requests=f.requests,missing=sum(r['missing'] for r in coverage.values()),matched=len(seen),downloadedReviewCandidates=len(rows),approvedNewPhotos=0,held=held,errors=errors,records=rows)
    (a.out/'report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps({k:v for k,v in result.items() if k not in ('held','records','errors')},ensure_ascii=False),flush=True)
    print('Holds:',dict(collections.Counter(r['reason'] for r in held)),'Errors:',errors[:20],flush=True)
if __name__=='__main__':main()
