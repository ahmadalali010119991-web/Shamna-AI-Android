#!/usr/bin/env python3
"""Read-only live audit of the existing Midan client's download/update bridge."""
import json
import urllib.request
import urllib.error
from audit_baselines import NoRedirect
from pathlib import Path

BASE="https://midan-archive.midan-khabar.workers.dev"
NEW="https://midan-app-releases.midan-khabar.workers.dev"
ROW=json.loads((Path(__file__).parent/"baseline_catalog.json").read_text())["apps"]["midan"]
def get(url):
    request=urllib.request.Request(url,headers={"User-Agent":"Midan-Release-Audit/1","Cache-Control":"no-cache"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(request,timeout=25) as r:
            return r.status,r.headers,r.read(32768)
    except urllib.error.HTTPError as error:
        return error.code,error.headers,b""
def check():
    status,h,_=get(BASE+"/api/download?app=midan")
    redirect=status==302 and h.get("Location")==NEW+"/download/midan"
    status,h,body=get(BASE+"/api/release?app=midan-alkhabar")
    old=json.loads(body) if status==200 else {}
    new_status,new_h,new_body=get(NEW+"/api/release?app=midan-alkhabar")
    new=json.loads(new_body) if new_status==200 else {}
    fields=("versionCode","versionName","packageName","apkUrl","sha256","certificateSha256")
    checks={
        "legacy_download_redirect":redirect,
        "legacy_manifest_status":status==200,
        "independent_manifest_status":new_status==200,
        "exact_matching_manifests":all(old.get(k)==new.get(k) and old.get(k) is not None for k in fields),
        "apk_matches_verified_public_baseline":old.get("sha256")==ROW["sha256"] and old.get("apkUrl")==ROW["url"],
        "legacy_no_store":"no-store" in h.get("Cache-Control",""),
        "independent_no_store":"no-store" in new_h.get("Cache-Control",""),
    }
    print(json.dumps(checks,indent=2))
    return all(checks.values())
if __name__=="__main__":
    raise SystemExit(0 if check() else 1)
