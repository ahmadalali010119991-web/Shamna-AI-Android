import re, subprocess, time, xml.etree.ElementTree as ET
PACKAGE = "com.midanalkhabar.app"
def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=30).decode(errors="replace")
def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/midan-ui.xml")
    return list(ET.fromstring(adb("exec-out", "cat", "/sdcard/midan-ui.xml")).iter("node"))
def label(node):
    return " ".join(node.get(k,"") for k in ("text","content-desc")).strip()
def tap(node):
    x,y,r,b = map(int,re.findall(r"\d+",node.get("bounds","")))
    adb("shell","input","tap",str((x+r)//2),str((y+b)//2))
def playing():
    dump=adb("shell","dumpsys","media_session")
    for section in re.split(r"(?m)(?=^\s*package=)",dump):
        if section.lstrip().startswith("package="+PACKAGE) and re.search(r"state=(?:3\b|PLAYING)",section):
            return True
    return False
adb("shell","am","start","-W","-n",PACKAGE+"/.MainActivity","-a","android.intent.action.VIEW","-d","https://midan-archive.midan-khabar.workers.dev/open.html?mid=1750")
time.sleep(5)
seen_article=False
for attempt in range(12):
    ui=nodes()
    labels=[label(n) for n in ui if label(n)]
    seen_article |= any("قلب الرقة" in x or "الأعلام السورية" in x for x in labels)
    if attempt in (0,4,8,11): print("UI",attempt,[s[:100] for s in labels[:28]],flush=True)
    if seen_article and playing():
        time.sleep(2)
        if playing():
            print("PASS signed Midan APK opened article 1750 and Android reports its active playback",flush=True)
            break
    action=next((n for n in ui if seen_article and re.search(r"تشغيل|شاهد الفيديو|عرض الفيديو|^play(?: video)?$",label(n),re.I)),None)
    if action is not None: tap(action)
    else:
        permission=next((n for n in ui if n.get("resource-id","").endswith("permission_deny_button")),None)
        if permission is not None: tap(permission)
        elif seen_article and attempt in (3,7): adb("shell","input","swipe","500","1450","500","620","450")
    time.sleep(3)
else: raise SystemExit("Playback not verified in the installed application")
