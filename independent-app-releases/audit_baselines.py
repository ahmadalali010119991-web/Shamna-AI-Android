#!/usr/bin/env python3
"""Read-only download audit of exact existing release assets. No publishing."""
import json
import pathlib
import tempfile
import urllib.parse
import urllib.error
import urllib.request
from verify_release import inspect, PINS

ROOT = pathlib.Path(__file__).parent
GATEWAY = "https://midan-app-releases.midan-khabar.workers.dev"
HOSTS = {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com",
         "pjmjhlwwjmtcrtlabpoz.supabase.co"}
def check_url(url):
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.password or u.port or u.fragment:
        raise ValueError("unapproved download host: " + str(u.hostname))
class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def download(row, path):
    check_url(row["url"])
    opener = urllib.request.build_opener(SafeRedirect())
    expected = row["bytes"]
    if not 1024 <= expected <= 200*1024*1024:
        raise ValueError("invalid expected size")
    total = 0
    req = urllib.request.Request(row["url"], headers={"User-Agent":"Midan-Release-Audit/1","Accept-Encoding":"identity"})
    with opener.open(req, timeout=60) as response, path.open("xb") as file:
        if response.status != 200:
            raise ValueError("unexpected response")
        while chunk := response.read(1024*1024):
            total += len(chunk)
            if total > expected:
                raise ValueError("size exceeds baseline")
            file.write(chunk)
    if total != expected:
        raise ValueError("size differs from baseline: received %d, expected %d" % (total,expected))

def route_check(app, row):
    import urllib.error
    req = urllib.request.Request(GATEWAY+"/download/"+app, headers={"User-Agent":"Midan-Release-Audit/1"})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=20) as res:
            return False
    except urllib.error.HTTPError as error:
        return error.code == 302 and error.headers.get("Location") == row["url"]

def audit(aapt, apksigner, selected=None):
    catalog=json.loads((ROOT/"baseline_catalog.json").read_text("utf-8"))
    results=[]
    for app,row in catalog["apps"].items():
        if selected and app not in selected:
            continue
        out={"app":app, "gatewayRedirectVerified":False, "baselineVerified":False}
        try:
            out["gatewayRedirectVerified"]=route_check(app,row)
        except Exception as e:
            out["gatewayError"]=type(e).__name__
        try:
            with tempfile.TemporaryDirectory() as work:
                p=pathlib.Path(work)/"baseline.apk"
                download(row,p)
                info=inspect(p,aapt,apksigner)
                out.update(info)
                package,pin=PINS[app]
                if info["packageName"] != package:
                    out["status"]="package_mismatch"
                elif row.get("sha256") and row["sha256"] != info["apkSha256"]:
                    out["status"]="digest_mismatch"
                elif not pin:
                    out["status"]="certificate_observed_not_pinned"
                elif info["certificateSha256"] != pin:
                    out["status"]="signer_mismatch"
                else:
                    out["status"]="baseline_verified"
                    out["baselineVerified"]=True
        except Exception as e:
            out["status"]="audit_failed"
            out["errorType"]=type(e).__name__
            if isinstance(e, urllib.error.HTTPError):
                out["httpStatus"]=e.code
            elif isinstance(e, ValueError):
                out["detail"]=str(e)[:200]
            elif hasattr(e,"returncode"):
                out["toolExitCode"]=e.returncode
        results.append(out)
    print(json.dumps(results,indent=2,ensure_ascii=False))
    return all(r["gatewayRedirectVerified"] and r["baselineVerified"] for r in results)

if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--app", action="append", choices=["midan","hasibat","shamna","dallalna"])
    parser.add_argument("--aapt",default="aapt")
    parser.add_argument("--apksigner",default="apksigner")
    args=parser.parse_args()
    raise SystemExit(0 if audit(args.aapt,args.apksigner,args.app) else 1)
