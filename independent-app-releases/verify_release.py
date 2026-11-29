#!/usr/bin/env python3
"""Read-only preflight. Does not publish files or modify installed apps."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess

MAX_BYTES = 200 * 1024 * 1024
PINS = {
    "midan": ("com.midanalkhabar.app", "079a8d353edd9aaff1f8731fe459d64152ca2164d66fe081c2fbc73d32ef5a3c"),
    "hasibat": ("com.syrianlira.calculator", "ae4461cd1629197505fea7bc540c5c63bac447a40dd66fb57433962f1d8946b5"),
    "shamna": ("com.shamna.ai", "16d9d351e4da9f6bfa175adbecd337a35ac6ff6b9b1bbec3291ec956fc431dcf"),
    "shamna-qa": ("com.shamna.qa", "65f1224f1c8539870478c1ffccfb82e02adf803686eab1a17385e547239f863e"),
    "dallalna": ("com.dallalna.android", None),
}

def extract_certificate(sig):
    # Android SDK output differs across build-tools releases.
    pattern = re.compile(r"^[ \t]*(?:(Signer #[0-9]+)|((?:V1|V2|V3|V3\.1|V4) Signer(?: #[0-9]+)?):?)[ \t]+certificate SHA-256 digest:[ \t]*([0-9a-f]{64})[ \t\r]*$", re.I | re.M)
    matches = list(pattern.finditer(sig))
    seen = set()
    values = set()
    for m in matches:
        label = (m.group(1) or m.group(2)).lower()
        if re.search(r"#[0-9]+", label) and not label.endswith("#1"):
            raise ValueError("Multiple signer indices")
        scheme = label.split(" signer")[0] if m.group(2) else "legacy"
        if scheme in seen:
            raise ValueError("Repeated signer in scheme")
        seen.add(scheme)
        values.add(m.group(3).lower())
    fields = [line for line in sig.splitlines() if re.search(r"certificate SHA-256 digest\s*:", line, re.I) and not re.match(r"^\s*Source Stamp", line, re.I)]
    if not matches or len(fields) != len(matches) or len(values) != 1:
        raise ValueError("Unexpected signing identities or unrecognized certificate format")
    return next(iter(values))

def inspect(path, aapt="aapt", apksigner="apksigner"):
    path = pathlib.Path(path)
    if path.is_symlink() or not path.is_file() or not 1024 <= path.stat().st_size <= MAX_BYTES:
        raise ValueError("Invalid APK size or path")
    path = path.resolve()
    badging = subprocess.check_output([aapt, "dump", "badging", str(path)], text=True, timeout=60, stderr=subprocess.STDOUT)
    match = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'", badging, re.M)
    if not match:
        raise ValueError("Package metadata missing")
    pkg, code, name = match.groups()
    code = int(code)
    if not 0 < code <= 2100000000 or not re.fullmatch(r"[A-Za-z0-9._+-]{1,64}", name):
        raise ValueError("Invalid version")
    sig = subprocess.check_output([apksigner, "verify", "--verbose", "--print-certs", str(path)], text=True, timeout=120, stderr=subprocess.STDOUT)
    cert = extract_certificate(sig)
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while chunk := file.read(1024 * 1024):
            digest.update(chunk)
    return {"packageName": pkg, "versionCode": code, "versionName": name,
            "certificateSha256": cert, "apkSha256": digest.hexdigest(),
            "apkSize": path.stat().st_size}

def validate(app, baseline, incoming):
    package, pin = PINS[app]
    if not pin:
        raise ValueError("Trusted certificate must be established before enabling this app")
    for record in (baseline, incoming):
        if record["packageName"] != package or record["certificateSha256"] != pin:
            raise ValueError("Package or signer mismatch")
    if incoming["versionCode"] <= baseline["versionCode"]:
        raise ValueError("Version is not newer")
    if incoming["apkSha256"] == baseline["apkSha256"]:
        raise ValueError("Identical file")
    return {"app": app, "state": "signature_and_version_verified_only", **incoming,
            "additionalChecksRequired": True,
            "publicationAuthorized": False}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("app", choices=PINS)
    parser.add_argument("baseline")
    parser.add_argument("candidate")
    parser.add_argument("--aapt", default="aapt")
    parser.add_argument("--apksigner", default="apksigner")
    args = parser.parse_args()
    base = inspect(args.baseline, args.aapt, args.apksigner)
    candidate = inspect(args.candidate, args.aapt, args.apksigner)
    print(json.dumps(validate(args.app, base, candidate), ensure_ascii=False))

if __name__ == "__main__":
    main()
