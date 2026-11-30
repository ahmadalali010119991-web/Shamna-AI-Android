#!/usr/bin/env python3
"""Fail closed if Shamna QA updater/build script regress to the retired Cloudflare host."""
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[1]
manager=(ROOT/"android-updater/ShamnaUpdateManager.java").read_text("utf-8")
builder=(ROOT/"android-heritage/build_shamna_hourly_17.py").read_text("utf-8")
OLD="midan-app-releases.midan-khabar.workers.dev"
NEW="midan-al-khabar.vercel.app"
checks={
 "manager uses Vercel origin": f'https://{NEW}' in manager,
 "manager no longer references Cloudflare": OLD not in manager,
 "exact Shamna manifest path retained": '"/api/release?app=shamna"' in manager,
 "exact content-addressed APK path retained": '"/files/managed/shamna/"' in manager,
 "QA package guard retained": 'com.shamna.qa' in manager,
 "builder requires Vercel origin": f'https://{NEW}' in builder,
 "builder rejects retired origin": OLD in builder and "refusing Cloudflare dependency" in builder,
 "builder embeds Vercel host in DEX assertion": f'b"{NEW}"' in builder,
}
for name,ok in checks.items():print(("PASS" if ok else "FAIL")+": "+name)
if not all(checks.values()):sys.exit(1)
print("PASS: Shamna QA source is prepared for the Vercel-to-Railway gateway; installed APK still needs rebuild with the original QA key.")
