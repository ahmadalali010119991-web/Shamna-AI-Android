"""Patch only two disassembled classes of Hasibat 1.8.26 (build 39).
Inputs: original APK, disassembled folder from baksmali 2.5.2, empty staging directory.
Does not repack, install, sign, publish, or modify any source file.
"""
from pathlib import Path
from hashlib import sha256
import re
import sys

APK_SHA = 'c5808ce7776f00ac83663ca923d374eed9594f39d4a63ba2bbc848f708182f44'
ORIGINALS = {
    'InAppUpdater.smali': '2f5a1465252c9471bbbba1b1d1793a489d9097c11347ff1ca566a008526fe348',
    'TrustedReleasePolicy.smali': 'bce465514f95f5847d4735731732fc164bfba45d592cac050be43f8072906210',
}
CLASSES = Path('com/syrianlira/calculator')
OLD = 'https://raw.githubusercontent.com/ahmadalali010119991-web/Shamna-AI-Android/hasibat-al-lira/hasibat-update.json?v='
MANIFEST = 'https://midan-app-releases.midan-khabar.workers.dev/api/hasibat-release?v='
DOWNLOAD = 'https://release-center-production.up.railway.app/download/hasibat'

def one(s, fragment, replacement):
    if s.count(fragment) != 1:
        raise ValueError('Original instruction anchor changed')
    return s.replace(fragment, replacement, 1)

def patch(apk, source, out):
    if sha256(apk.read_bytes()).hexdigest() != APK_SHA:
        raise ValueError('Wrong APK: exact signed Hasibat 1.8.26 build 39 is required')
    if source.resolve() == out.resolve() or out.exists() and any(out.iterdir()):
        raise ValueError('Choose a separate empty staging directory')
    inputs = {}
    for filename, digest in ORIGINALS.items():
        p = source / CLASSES / filename
        if sha256(p.read_bytes()).hexdigest() != digest:
            raise ValueError('Unexpected original class: ' + filename)
        inputs[filename] = p.read_text()
    updater = one(inputs['InAppUpdater.smali'], OLD, MANIFEST)
    method = r'(?ms)^\.method static getRemoteManifest\(Landroid/content/Context;\)Lorg/json/JSONObject;.*?^\.end method'
    updater, n = re.subn(method, '''.method static getRemoteManifest(Landroid/content/Context;)Lorg/json/JSONObject;
    .registers 2
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    invoke-static {}, Lcom/syrianlira/calculator/InAppUpdater;->getGitHubManifest()Lorg/json/JSONObject;

    move-result-object v0

    return-object v0
.end method''', updater)
    if n != 1 or 'DallalnaReleaseSource;->latest(' in updater or MANIFEST not in updater:
        raise ValueError('Did not isolate the owner-approved manifest')
    anchor = '    if-eqz p0, :cond_6e\n\n    :try_start_3'
    policy = one(inputs['TrustedReleasePolicy.smali'], anchor, '''    if-eqz p0, :cond_6e

    const-string v1, "''' + DOWNLOAD + '''"

    invoke-virtual {v1, p0}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result v2

    if-eqz v2, :hasibat_original_rules

    const/4 v0, 0x1

    return v0

    :hasibat_original_rules
    :try_start_3''')
    target = out / CLASSES
    target.mkdir(parents=True, exist_ok=True)
    (target / 'InAppUpdater.smali').write_text(updater)
    (target / 'TrustedReleasePolicy.smali').write_text(policy)

if __name__ == '__main__':
    patch(*(Path(p) for p in sys.argv[1:]))
