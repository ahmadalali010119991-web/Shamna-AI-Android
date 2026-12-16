"""Recover original historical revisions, never auto-promote a recovered candidate."""
import hashlib, json, pathlib, time, urllib.parse
import requests
from PIL import Image,ImageOps
ROOT=pathlib.Path('.')
OUT=ROOT/'original-revision-recovery';OUT.mkdir(exist_ok=True)
LEDGER=json.loads((ROOT/'catalog/portrait_original_revision_review_20261216.json').read_text())
S=requests.Session()
S.headers['User-Agent']='MidanStudioCatalogReview/1.0 (https://github.com/ahmadalali010119991-web/Shamna-AI-Android)'
def key(url):
    u=urllib.parse.urlsplit(url)
    assert u.scheme=='https' and u.hostname=='upload.wikimedia.org' and not u.username and not u.password
    return urllib.parse.unquote(u.path)
def verified_recovery(e):
    title=urllib.parse.unquote(urllib.parse.urlsplit(e['source']).path).removeprefix('/wiki/')
    response=S.get('https://commons.wikimedia.org/w/api.php',params=dict(action='query',titles=title,prop='imageinfo',iiprop='url|sha1|size|timestamp',iilimit=50,format='json',maxlag=5),timeout=30)
    response.raise_for_status()
    doc=response.json()
    if 'error' in doc:raise ValueError(str(doc['error']))
    versions=[v for p in doc['query']['pages'].values() for v in p.get('imageinfo',[]) if v.get('url') and key(v['url'])==key(e['archiveUrl'])]
    assert len(versions)==1,'historical version not confirmed by API'
    v=versions[0]
    assert (v['width'],v['height'])==(e['archiveWidth'],e['archiveHeight'])
    time.sleep(1.2)
    with S.get(e['archiveUrl'],timeout=45,stream=True,allow_redirects=False) as resp:
        assert resp.status_code==200, str(resp.status_code)
        b=bytearray()
        for chunk in resp.iter_content(65536):
            b.extend(chunk)
            assert len(b)<=20*1024*1024
    h=hashlib.sha1(b).hexdigest()
    assert h==v['sha1'] or int(h,16)==int(v['sha1'],36)
    p=OUT/(e['id']+'-original.jpg')
    import io
    with Image.open(io.BytesIO(b)) as im:
        im.load()
        assert im.format=='JPEG' and im.size==(e['archiveWidth'],e['archiveHeight'])
        assert min(im.size)>=1080 and max(im.size)>=1920
        thumb=ImageOps.exif_transpose(im).convert('RGB');thumb.thumbnail((800,800));thumb.save(OUT/(e['id']+'-review.jpg'),'JPEG',quality=90)
    p.write_bytes(b)
    return dict(e,sha256=hashlib.sha256(b).hexdigest(),archiveSha1=h,archiveTimestamp=v['timestamp'],file=p.name,production_approved=False,reviewRequired=True,status='original_bytes_verified_pending_duplicate_and_visual_review')
def main():
    report=[]
    for e in LEDGER['entries']:
        if e['decision']!='hold_recover_original':continue
        try:report.append(verified_recovery(e))
        except (requests.RequestException,AssertionError,ValueError,KeyError,OSError) as exc:report.append(dict(id=e['id'],status='hold',reason=str(exc),production_approved=False))
        (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
        print(e['id'],report[-1]['status'],flush=True)
        if 'maxlag' in report[-1].get('reason','') or report[-1].get('reason') in ('429','503'):break
        time.sleep(1.2)
if __name__=='__main__':main()
