#!/usr/bin/env python3
"""Read-only verification of authenticated Telegram candidates. Never publishes."""
import argparse
import hashlib
import json
import os
import pathlib
import tempfile
import urllib.request
import urllib.parse
import urllib.error
from verify_release import inspect, PINS

BASE = "https://midan-app-releases.midan-khabar.workers.dev"
LIMIT = 20 * 1024 * 1024
# Known highest recovered versions, not an assertion that all are publicly available.
# Deliberately disable identities without a verified current production baseline.
FLOORS = {"midan": 16, "hasibat": 39}
class Reject(Exception): pass
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
OPENER = urllib.request.build_opener(NoRedirect())
def token():
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    url += ("&" if "?" in url else "?") + urllib.parse.urlencode({"audience": BASE + "/ci-release-v1"})
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with OPENER.open(req, timeout=20) as r:
        return json.loads(r.read(32768))["value"]
def get(path, credential):
    return OPENER.open(urllib.request.Request(BASE + path, headers={"Authorization": "Bearer " + credential, "User-Agent": "Midan-Release-Audit/1", "Cache-Control": "no-cache", "Accept-Encoding": "identity"}), timeout=45)
def valid_candidate(row):
    return isinstance(row, dict) and set(row) == {"mid","bytes"} and type(row["mid"]) is int and 1 <= row["mid"] <= 99999999 and type(row["bytes"]) is int and 1024 <= row["bytes"] <= LIMIT
def list_candidates(credential):
    with get("/internal/ci/candidates", credential) as r:
        raw = r.read(16385)
        if r.status != 200 or len(raw)>16384: raise Reject("invalid_list")
        rows = json.loads(raw)["candidates"]
        if not isinstance(rows,list) or len(rows)>10 or not all(valid_candidate(x) for x in rows) or len({x["mid"] for x in rows})!=len(rows):
            raise Reject("invalid_list")
        return rows
def save_bytes(response, path, expected):
    digest=hashlib.sha256()
    size=0
    declared=response.headers.get("X-Release-Sha256","")
    if response.status!=200 or response.headers.get("X-Release-Verification")!="bytes-only" or response.headers.get("Content-Length")!=str(expected) or len(declared)!=64 or any(c not in "0123456789abcdef" for c in declared):
        raise Reject("invalid_download_metadata")
    with path.open("xb") as f:
        while chunk:=response.read(1024*1024):
            size+=len(chunk)
            if size>expected: raise Reject("oversize")
            digest.update(chunk)
            f.write(chunk)
    if size!=expected or digest.hexdigest()!=declared: raise Reject("integrity_mismatch")
    return declared
def assess(info, manifest):
    app=next((a for a,(pkg,_) in PINS.items() if pkg==info["packageName"]),None)
    if app not in FLOORS: raise Reject("production_identity_not_enabled")
    if info["certificateSha256"]!=PINS[app][1]: raise Reject("signer_mismatch")
    floor=FLOORS[app]
    if manifest is not None:
        if manifest.get("packageName")!=PINS[app][0] or manifest.get("certificateSha256")!=PINS[app][1] or type(manifest.get("versionCode")) is not int or manifest["versionCode"]<1:
            raise Reject("untrusted_public_manifest")
        floor=max(floor,manifest["versionCode"])
    if info["versionCode"]<=floor: raise Reject("not_newer_than_verified_reference")
    return app
def public_manifest(app):
    req=urllib.request.Request(BASE+"/api/release?app="+app,headers={"User-Agent":"Midan-Release-Audit/1","Cache-Control":"no-cache"})
    try:
        with OPENER.open(req,timeout=20) as r:
            raw=r.read(16385)
            if r.status!=200 or len(raw)>16384: raise Reject("manifest_unavailable")
            return json.loads(raw)
    except urllib.error.HTTPError as e:
        if e.code==503 and app=="hasibat": return None
        raise
def audit(aapt,apksigner):
    rows=list_candidates(token())
    # Bound CI effort; no scheduled downloads or persistent state in this preflight.
    results=[]
    for row in rows[:2]:
        out={"mid":row["mid"],"publicationAuthorized":False}
        try:
            with tempfile.TemporaryDirectory() as d:
                p=pathlib.Path(d)/"candidate.apk"
                with get("/internal/ci/candidate/"+str(row["mid"]), token()) as r:
                    sha=save_bytes(r,p,row["bytes"])
                info=inspect(p,aapt,apksigner)
                if info["apkSha256"]!=sha or info["apkSize"]!=row["bytes"]: raise Reject("inspected_bytes_changed")
                app=next((a for a,(pkg,_) in PINS.items() if pkg==info["packageName"]),None)
                if app not in FLOORS: raise Reject("production_identity_not_enabled")
                app=assess(info,public_manifest(app))
                out.update({"app":app,"state":"signature_and_version_verified_only",**info,"additionalChecksRequired":True})
        except Reject as e:
            out.update({"state":"rejected_or_deferred","reason":str(e)})
        except Exception as e:
            out.update({"state":"verification_unavailable","reason":type(e).__name__})
        results.append(out)
    print(json.dumps({"pending":len(rows),"processed":len(results),"results":results,"publicationAuthorized":False},ensure_ascii=False))
    return not any(x["state"]=="verification_unavailable" for x in results)
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--aapt",default="aapt")
    p.add_argument("--apksigner",default="apksigner")
    args=p.parse_args()
    raise SystemExit(0 if audit(args.aapt,args.apksigner) else 1)
