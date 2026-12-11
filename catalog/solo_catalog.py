"""Conservative offline screening; never infer the identity of a detected face."""
import argparse, ast, collections, hashlib, json, pathlib
from PIL import Image, ImageOps, ImageDraw, ImageEnhance
import cv2,numpy as np
ROOT=pathlib.Path(__file__).resolve().parents[1]
# Visual composition review of the five 1.7.0 pass contact sheets (79 thumbnails).
# Additional visible people, including distant or partly obscured bystanders.
VISUAL_MULTI=["p012-v1","p016-v3","p018-v2","p025-v1","p025-v3","p037-v1","p038-v4","p042-v2","p042-v4","p044-v3","p066-v2","p068-v2","p070-v1","p071-v2","p071-v6","p073-v3","p075-v1","p076-v5","p080-v1","p081-v1","p081-v3","p082-v1","p082-v2","p082-v5","p084-v2","p091-v2","p098-v2","p105-v2","p109-v3","p113-v1","p121-v5","p132-v4","p137-v1","p141-v1","p141-v2"]
# These two frames have uncertain edge/background content; retain for review, not approval.
VISUAL_UNCERTAIN=['p132-v2','p138-v3','p119-v2']
# Visual review of all 110 contact-sheet candidates in completed catalog 1.7.2.
VISUAL_MULTI += ["p025-v5","p067-v3","p075-v6","p084-v3","p093-v3","p094-v6","p102-v5","p114-v6","p134-v5","p134-v6","p136-v3","p140-v1","p141-v4","p079-v4","p090-v4","p093-v2","p104-v3","p104-v5","p114-v5","p117-v4","p135-v2","p145-v5"]

# Composition review of the 20 new 1.7.3 thumbnails.
VISUAL_MULTI += ["p026-v5","p074-v6","p094-v7","p105-v3","p105-v4","p128-v2","p131-v3","p131-v4","p137-v6","p140-v2","p142-v6","p146-v3"]

# 1.7.4: visible additional people, ambiguous composition, duplicate or wrong-source assignments.
VISUAL_MULTI += ["p080-v3","p091-v5","p110-v3","p111-v4","p128-v3"]
VISUAL_UNCERTAIN += ["p071-v7","p077-v6","p108-v3","p109-v4"]
SOURCE_EXCLUDED={"p092-v5":"File title explicitly names Yvette Cooper, not the assigned person", "p068-v4":"Named source title centers on Vyacheslav Volodin; isolated subject attribution unresolved", "p077-v5":"Visually near-identical official portrait to p077-v1; review source edition before use", "p116-v2":"Undated historical-looking portrait; capture date requires source confirmation"}

# 1.7.5: manual review of all 38 new contact-sheet entries.
VISUAL_MULTI += ["p092-v6","p106-v5","p107-v2","p116-v5","p124-v2","p124-v3","p134-v8","p145-v7","p121-v8"]
VISUAL_UNCERTAIN += ["p094-v8","p114-v8"]
SOURCE_EXCLUDED.update({"p080-v4":"Source title identifies a visit involving Crown Princess Victoria; assignment to the named German president is unresolved","p076-v9":"Duplicate photographic portrait of p076-v8","p076-v10":"Cropped duplicate of p076-v8","p077-v9":"Duplicate photographic portrait of p077-v8","p123-v3":"Cropped duplicate of p123-v2","p123-v5":"Cropped duplicate of p123-v4","p116-v4":"Undated archival portrait; actual capture date unresolved","p070-v6":"Actual capture date requires verification before archival use"})

# 1.7.6: manual review of the 31 new photographs; two recovered crops were reviewed earlier.
VISUAL_MULTI += ["p027-v10","p077-v10","p090-v6","p106-v6","p114-v9","p115-v3","p131-v5","p147-v8","p147-v9","p148-v4"]
VISUAL_UNCERTAIN += ["p076-v11"]
SOURCE_EXCLUDED.update({"p033-v3":"Source title centers on a visit by a different official; isolated subject attribution requires more source evidence"})

# 1.7.7: visual review of all eleven new entries.
VISUAL_MULTI += ["p104-v7","p114-v11","p132-v6","p147-v10"]
VISUAL_UNCERTAIN += ["p128-v4"]

# 1.7.8: five of six newly discovered photos show additional people.
VISUAL_MULTI += ['p027-v11','p095-v4','p114-v12','p115-v4','p138-v4']

# 1.7.9: review of 19 new entries against previous sheets and source titles.
VISUAL_MULTI += ["p114-v13","p140-v3"]
SOURCE_EXCLUDED.update({"p064-v3":"Source title names a telephone conversation between Salome Zourabichvili and Recep Tayyip Erdogan, not sole photographic attribution to assigned subject","p070-v7":"Same photographic portrait as p070-v8; keep wider framing","p071-v8":"Same photographic portrait as p071-v5","p073-v9":"Event title identifies Trump Accounts remarks but does not establish isolated speaker attribution","p076-v13":"Same official photograph as p076-v8","p076-v14":"Same official photograph as p076-v8","p116-v7":"Undated archival portrait; actual capture date unresolved","p117-v5":"Visible satirical graphic alterations and inserted speech bubble; not documentary portrait","p122-v5":"Same photographic portrait as p122-v4"})

# 1.8.0: visual review of 28 newly discovered photographs; five recovered assets were reviewed earlier.
VISUAL_MULTI += ["p025-v6","p070-v10","p079-v9","p094-v9","p131-v7","p132-v7","p137-v7","p141-v5","p143-v2","p143-v3"]
VISUAL_UNCERTAIN += ["p123-v7"]
SOURCE_EXCLUDED.update({"p070-v9":"Duplicate official photograph of p070-v8, different crop","p078-v4":"Other people visible and source title names Donald Trump rather than the assigned person","p093-v4":"Subject too distant for editorial portrait use","p138-v6":"Duplicate photographic portrait of p138-v1, full-length edition"})

# 1.8.1: review of 15 new entries and source titles.
VISUAL_MULTI += ["p076-v16","p079-v10","p132-v8","p132-v9","p136-v7"]
SOURCE_EXCLUDED.update({"p090-v7":"Source title explicitly names Salome Zourabichvili talking to Emmanuel Macron; remote participant is not photographic subject","p093-v5":"Source title identifies Charles III, Duke of Lorraine, historical engraving","p093-v6":"Source title identifies Charles III, Duke of Lorraine, historical engraving","p093-v7":"Source title identifies Charles III, Duke of Lorraine, historical engraving from 1595","p138-v7":"Duplicate official photograph of p138-v1, differently cropped"})

# 1.8.2: review all eight new images against visible composition and source titles.
VISUAL_MULTI += ['p067-v4','p067-v5','p079-v11','p083-v4','p093-v8']
VISUAL_UNCERTAIN += ['p075-v7']

# 1.8.3: reviewed both new images in artifact 16157891956 against coverage.json.
SOURCE_EXCLUDED['p067-v6'] = 'File title identifies Ömer Eşki, not Özgür Özel'
VISUAL_MULTI.append('p131-v8')

# 1.8.4 bulk100: review 19 newly discovered images; two checked-in photos were reviewed separately.
VISUAL_MULTI += ["p064-v4","p093-v9","p095-v5","p111-v5","p112-v6","p117-v6","p124-v5","p131-v10","p148-v5"]
SOURCE_EXCLUDED.update({"p106-v7":"Same EPP congress as retained p106-v9; distinct event policy","p106-v8":"Same EPP congress as retained p106-v9; more distant framing","p112-v5":"Screen showing subject within crowd, not a standalone source portrait","p132-v10":"Source title identifies Donald Trump rather than assigned Lee Jae-myung"})

# 1.8.4 bulk: inspected all 21 new entries, including two repository-backed reviewed crops.
VISUAL_MULTI += ["p064-v4","p093-v9","p095-v5","p106-v7","p106-v8","p111-v5","p112-v6","p117-v6","p124-v5","p131-v10","p148-v5"]
SOURCE_EXCLUDED.update({"p112-v5":"Projected image on an event screen, with attendees; not a direct single-person portrait","p132-v10":"Source describes the US president's visit; isolated speaker attribution to the assigned South Korean official is not established"})

# 1.8.5: inspected the four new contact sheets; conservative holds remain outside the selectable gallery.
VISUAL_MULTI += ["p002-v5","p018-v4","p023-v1","p026-v6","p038-v5","p042-v6","p044-v7","p067-v7","p067-v8","p067-v9","p067-v10","p067-v11","p075-v9","p083-v5","p090-v8","p102-v8","p106-v10","p108-v8","p121-v9","p121-v10","p124-v6","p124-v7","p124-v8","p124-v9","p131-v11","p140-v6"]
VISUAL_UNCERTAIN += ["p083-v6","p083-v7","p139-v4"]
SOURCE_EXCLUDED.update({"p068-v6":"Source title names another official at the inauguration; exact isolated attribution needs further evidence","p068-v7":"Source title names another official at the inauguration; exact isolated attribution needs further evidence","p080-v5":"Source caption concerns a royal visit; isolated subject attribution conflicts with assigned group","p080-v6":"Source caption concerns a royal visit; isolated subject attribution conflicts with assigned group","p093-v10":"Subject too distant and event title does not establish individual attribution","p094-v12":"Same official photograph as p094-v11, different crop","p125-v3":"Same source event and near-identical framing as reviewed native crop; hold distinctness review","p125-v4":"Same source event and near-identical framing as reviewed native crop; hold distinctness review","p136-v9":"Subject too distant for reliable editorial portrait","p138-v10":"Official portrait edition of existing source photograph; hold duplicate review","p138-v11":"Official portrait edition of existing source photograph; hold duplicate review","p139-v3":"Subject too distant for reliable portrait","p097-v6":"Near-identical setup and gesture sequence as p097-v5; hold distinctness review","p148-v7":"Near-identical framing to p148-v6; hold distinctness review"})

# 1.8.6: review of 16 new contact-sheet entries against existing portraits.
VISUAL_MULTI += ['p027-v12','p032-v4','p090-v9','p093-v11','p106-v12','p148-v9']
VISUAL_UNCERTAIN += ['p067-v12']
SOURCE_EXCLUDED.update({'p094-v13':'Alternate crop of existing p094-v11 official portrait','p079-v14':'Prefer distinct wider gesture frame p079-v15 from same speech'})

# 1.8.7: reviewed new-01.jpg and exact titles in coverage.json, artifact 16185318518.
VISUAL_MULTI += ['p027-v13','p135-v6','p135-v7','p140-v7','p148-v10']
SOURCE_EXCLUDED['p090-v10']='Interior architectural photograph, no usable individual portrait'

# 1.8.8: inspected both new contact sheets and their exact source titles.
VISUAL_MULTI += ["p023-v2","p059-v3","p069-v3","p069-v4","p078-v5","p084-v6","p102-v9","p106-v13","p112-v7","p115-v5","p122-v7","p122-v8","p124-v10","p125-v5","p133-v3","p135-v8","p142-v7","p144-v2","p144-v3","p146-v5"]
SOURCE_EXCLUDED.update({"p024-v4":"Source title explicitly identifies the spouse of the named Sultan, not the assigned subject","p115-v6":"Source title describes credentials of the newly appointed ambassador; insufficient evidence of the isolated subject"})

# Individually inspected originals from full-size review pack 16192180775.
VISUAL_MULTI += ['p124-v4','p132-v11']
VISUAL_UNCERTAIN += ['p080-v2']

# 1.8.9: review of both contact sheets and source titles.
VISUAL_MULTI += ["p015-v4","p022-v4","p023-v3","p023-v4","p057-v6","p065-v2","p078-v6","p102-v11","p106-v14","p107-v4","p111-v6","p118-v6","p122-v9","p130-v8","p132-v13","p141-v6","p141-v7","p143-v5","p144-v4","p144-v5"]
SOURCE_EXCLUDED.update({"p014-v3":"Bilateral meeting caption names two officials; no exact isolated attribution established","p065-v1":"Meeting source names two ministers; isolated speaker attribution is not established","p105-v5":"Source names three officials; isolated speaker attribution is not established","p093-v12":"Architecture photograph, not a usable individual portrait","p038-v8":"Similar same-event podium image; prefer p038-v7 for stronger framing","p068-v10":"Similar same-session seated composition; prefer p068-v9 for variety"})

# Additional individual full-frame review from pack 16192180775.
VISUAL_UNCERTAIN += ['p098-v4']
SOURCE_EXCLUDED['p071-v1']='Distant speaker occupies only a small fraction of the complete frame; withhold from strict portrait gallery'

# Final holds from completed 100-original review pack 16192180775.
VISUAL_UNCERTAIN += ['p086-v2','p140-v5']
SOURCE_EXCLUDED.update({'p027-v9':'Downward head angle and distant signing composition','p139-v2':'Distant downward-looking podium composition','p076-v12':'Downward head angle in desk composition','p122-v4':'Excessively tight head framing','p079-v6':'Distant podium composition'})

# The full-frame review ledger is authoritative for holds. Load it directly
# rather than requiring each new batch to duplicate IDs in static lists.
def apply_full_frame_holds(ledger, excluded):
    approvals=[row['id'] for row in ledger['approved']]
    holds=[row['id'] for row in ledger['holds']]
    if len(set(approvals+holds))!=len(approvals)+len(holds):
        raise ValueError('Conflicting or duplicate full-frame review decisions')
    if ledger.get('completedReviewPack') and ledger.get('reviewedCount')!=len(approvals)+len(holds):
        raise ValueError('Incomplete full-frame review ledger')
    for row in ledger['holds']:
        excluded.setdefault(row['id'], 'Full-frame review hold: '+row['reason'])

apply_full_frame_holds(json.loads((ROOT/'catalog/full_size_composition_187.json').read_text()), SOURCE_EXCLUDED)
PART4_LEDGER=ROOT/'catalog/full_size_composition_part4.json'
apply_full_frame_holds(json.loads(PART4_LEDGER.read_text()), SOURCE_EXCLUDED)
PART3=json.loads((ROOT/'catalog/full_frame_review_part3.json').read_text())
assert len(PART3['approved'])==64 and len(PART3['holds'])==22
assert len(set(PART3['approved'])|set(PART3['holds']))==86
for ident,reason in PART3['holds'].items():
    SOURCE_EXCLUDED.setdefault(ident,'Full-frame part 3 hold: '+reason)

# Composition-only thumbnail review of the 37 newly acquired photographs
# in artifact 16269960607 (run 48269146803). Clear rejects are withheld;
# the other 15 are candidates, not approvals, until full-size/source review.
THUMBNAIL_HOLDS_1810 = {
    "p001-v1": "Two people shaking hands",
    "p043-v3": "Several people in meeting scene",
    "p068-v12": "Printed photograph of other people dominates composition",
    "p079-v17": "Dark, distant podium scene",
    "p079-v18": "Downward-looking subject in dim scene",
    "p083-v8": "Multiple visible people and partial heads",
    "p091-v6": "Multiple people in meeting scene",
    "p097-v10": "Second person clearly visible",
    "p099-v2": "Street scene, not a portrait",
    "p106-v15": "Camera and foreground head dominate scene",
    "p107-v5": "Two people in meeting scene",
    "p110-v9": "Two people outdoors",
    "p132-v14": "Multiple people at dinner table",
    "p138-v14": "Downward-looking subject reading",
    "p139-v7": "Two visible people on stage",
    "p143-v6": "Multiple people in gallery",
    "p144-v6": "Distant ceremonial group, not a portrait",
    "p144-v7": "Two people shaking hands",
    "p144-v8": "Two people shaking hands",
    "p144-v9": "Two people shaking hands",
    "p144-v10": "Two people shaking hands",
    "p148-v13": "Distant podium view similar to p148-v12"
}
for ident,reason in THUMBNAIL_HOLDS_1810.items():
    SOURCE_EXCLUDED.setdefault(ident,'1.8.10 thumbnail review hold: '+reason)

# Actual review of all 18 new thumbnails from acquisition artifact 16277097988.
# p009-v2, p068-v13 and p129-v1 remain candidates, not approvals.
THUMBNAIL_HOLDS_1811 = {
    "p022-v5": "Multiple people at banquet",
    "p079-v19": "Two people walking",
    "p083-v9": "Second person visible at left edge",
    "p099-v3": "Sculpture, not a photograph of the person",
    "p113-v4": "Uniform detail, no portrait subject",
    "p115-v7": "Second person visible at table",
    "p128-v5": "Another person visible in background and foreground obstruction",
    "p139-v8": "Distant podium subject and obstructed body",
    "p143-v7": "Second person dominates foreground",
    "p144-v11": "Two people in ceremony",
    "p144-v12": "Two people shaking hands",
    "p144-v13": "Two people raising hands",
    "p144-v14": "Two people raising hands; near-identical event",
    "p146-v7": "Distant group at building entrance",
    "p148-v14": "Prominent monitor and podium obstruct subject"
}
for ident,reason in THUMBNAIL_HOLDS_1811.items():
    SOURCE_EXCLUDED.setdefault(ident,'1.8.11 thumbnail review hold: '+reason)

# Visual composition decisions for 14 new thumbnails in artifact 16285716093.
# p079-v21 and p145-v12 require independent source and full-frame review.
THUMBNAIL_HOLDS_1812 = {
    "p009-v3": "Wide meeting room with many people",
    "p033-v4": "Multiple people seated at meeting",
    "p040-v1": "Crowd and flags, not portrait",
    "p076-v21": "Second person occupies foreground",
    "p079-v20": "Downward-looking distant podium composition",
    "p080-v7": "Wide ceremonial group",
    "p098-v9": "Multiple people conversing",
    "p101-v2": "Group walking",
    "p108-v10": "Two seated people",
    "p131-v15": "Multiple people at ceremony",
    "p148-v15": "Subject obscured by broad desk and distant framing",
    "p148-v16": "Foreground monitor obscures subject; composition similar to other held frames"
}
for ident,reason in THUMBNAIL_HOLDS_1812.items():
    SOURCE_EXCLUDED.setdefault(ident,'1.8.12 thumbnail review hold: '+reason)

# 1.8.12 full-frame pack 16291243147 and 1.8.13 contact sheet 16293280106.
# Retain p022-v6, p124-v11, p146-v8 as provisional candidates only.
THUMBNAIL_HOLDS_1813 = {
    "p145-v12": "Full-frame review: partial foreground head visible at bottom right",
    "p076-v22": "Multiple partly visible people in lower-left background",
    "p095-v6": "Two people and distant architectural composition",
    "p097-v11": "Group ceremony with sculptures and multiple people",
    "p098-v10": "Two people shaking hands",
    "p101-v3": "Multiple people, including another person in background",
    "p101-v4": "Two people shaking hands",
    "p108-v11": "Second visible person in foreground",
    "p135-v9": "Two people embracing",
    "p135-v10": "Two people shaking hands",
    "p138-v15": "Two people in close composition",
    "p148-v17": "Monitor and desk obscure subject"
}
for ident,reason in THUMBNAIL_HOLDS_1813.items():
    SOURCE_EXCLUDED.setdefault(ident,'1.8.13 editorial review hold: '+reason)

# Actual review of the three 1.8.16 contact-sheet candidates.
# p108-v12 and p129-v2 remain provisional until independent full-frame and source audit.
SOURCE_EXCLUDED['p079-v23']='1.8.16 thumbnail review: two people at podium, not a solo portrait'

# Independent incremental source audit and full-frame review, run 48746380279.
SOURCE_EXCLUDED['p129-v2']='Irregular cutout and broad white margins reduce suitability for professional portrait layout'
INCREMENTAL_REVIEW_1816={
    'p108-v12':dict(personId='p108',source='https://commons.wikimedia.org/wiki/File:Mette_Frederiksen_(55042679535).jpg',license='CC BY-SA 4.0',width=3200,height=2286,sha256='246ab8ea585e38f91e6225e55dfa4ebf6b1a4d6a6d79c7c199a02f7b28259247',thumbSha256='d835d4ca675bb36e0c56193060dcfac77225740e0d7cf70cf75be61a99accd49')
}
def merge_incremental_1816(report,photos):
    count=0
    for group in report['groups']:
        for v in group['variants']:
            r=INCREMENTAL_REVIEW_1816.get(v['id'])
            if not r or group['id']!=r['personId']:continue
            if any(v.get(k)!=r[k] for k in ('source','license','width','height')):continue
            if v.get('quarantined') or v.get('soloExcluded') or v.get('synthetic'):continue
            paths=[(photos/(v['id']+suffix),r[key]) for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256'))]
            if not all(p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest()==digest for p,digest in paths):continue
            v.update(sourceMetadataPassed=True,sourceReview='Independent live source audit 48746380279, exact source and bytes',editorialCompositionVerified=True,editorialIdentityConfirmed=False,reviewRequired=True,sha256=r['sha256'],thumbSha256=r['thumbSha256'])
            count+=1
    return count

# Live source audit and full-frame composition review 48750169083.
SOURCE_EXCLUDED.update({
    "p022-v6": "Multi-person event caption does not identify sole visible subject",
    "p022-v7": "Other people visible and ambiguous multi-person source caption",
    "p076-v23": "Foreground people obscure portrait; fails isolated composition",
    "p124-v11": "Multi-person caption lacks specific individual attribution for this frame",
    "p124-v12": "Visible nameplate conflicts with catalog attribution",
    "p131-v16": "Two visible people, both named in source",
    "p135-v11": "Two visible people, both named in source"
})
SOURCE_EXCLUDED['p098-v11']='1.8.18 contact sheet: two foreground people meeting, additional background person; not an individual portrait'
INCREMENTAL_REVIEW_1817={
    "p014-v4": {
        "personId": "p014",
        "source": "https://commons.wikimedia.org/wiki/File:HRH_Prince_Mohammed_bin_Salman_Chairs_Extraordinary_Arab_and_Islamic_Summit_in_Riyadh_(2024).jpg",
        "license": "CC BY-SA 4.0",
        "width": 3200,
        "height": 2353,
        "sha256": "2d1c78355c927a4a2350c70a823fdad28c0fc5ab9f2d0b5332c3cf6f599a0b3b",
        "thumbSha256": "da257c72821d95e66fbf29a12eb3e1d169ea8804c1aae409ee0d1c97b19ea713"
    },
    "p079-v22": {
        "personId": "p079",
        "source": "https://commons.wikimedia.org/wiki/File:Friedrich_Merz,_2025.06.26_(03).jpg",
        "license": "Attribution",
        "width": 2128,
        "height": 3190,
        "sha256": "c701d8704a01d187aef766a13e51f3721985330cee7c136471f6bc2733f371ed",
        "thumbSha256": "f1681e8e3fbbec1314483993d9a1b2db81312251a566184582b4484df1059a24"
    },
    "p106-v16": {
        "personId": "p106",
        "source": "https://commons.wikimedia.org/wiki/File:Ulf_Kristersson_Bundeskanzleramt_2025.jpg",
        "license": "CC BY-SA 4.0",
        "width": 3200,
        "height": 2133,
        "sha256": "cc1bd3c78a95f784dc96ebe0646699b975055461e201d883ec29329987f3360a",
        "thumbSha256": "a91cf8449c7d59e89e81e725181abe21bc8bc48e4c28177a8621fcdddd911c7f"
    },
    "p128-v6": {
        "personId": "p128",
        "source": "https://commons.wikimedia.org/wiki/File:Prabowo_Subianto_2024_official_portrait_(3x4_cropped).jpg",
        "license": "Public domain",
        "width": 2402,
        "height": 3200,
        "sha256": "efbcb302e3dfa0d93291c57ce9d989293aa572894892f6b5a46909b154a8eab1",
        "thumbSha256": "bfd9059ef38784e5f6a7f7dad686312a1bb5f7bb2f8690f1d64f1ede1e2c8be8"
    },
    "p138-v16": {
        "personId": "p138",
        "source": "https://commons.wikimedia.org/wiki/File:Foto_oficial_de_Luiz_In%C3%A1cio_Lula_da_Silva_(cropped).jpg",
        "license": "CC BY 2.0",
        "width": 1708,
        "height": 2400,
        "sha256": "c465601e0f16ffc21270593ee015659ce4156e640141287f077f4cde62805b02",
        "thumbSha256": "1a8660d3311eac5b2f3a41b54e6293a8b7b7f4d5e5b9f3677ae5ccb2ff8859bc"
    },
    "p145-v13": {
        "personId": "p145",
        "source": "https://commons.wikimedia.org/wiki/File:Official_Portrait_of_Ursula_von_der_Leyen_(3x4_cropped).jpg",
        "license": "CC BY 4.0",
        "width": 2402,
        "height": 3200,
        "sha256": "f0cf7509f91e125ad291abc6f3db381c31995b21f451e0b647a76c90c15f2c84",
        "thumbSha256": "417d2344000ee30fec55fcf2b9081e510af0f89212092f8f558f48cf81a0d758"
    },
    "p146-v8": {
        "personId": "p146",
        "source": "https://commons.wikimedia.org/wiki/File:Antonio_Costa_Portrait_2024_(3x4_cropped1).jpg",
        "license": "Attribution",
        "width": 2399,
        "height": 3200,
        "sha256": "396b7c4f4b5a3891b3705f0693dc1bdbc6e709ac8d3796dc959c514c45e953cb",
        "thumbSha256": "85e0e91ff2fd07deae8379964fcf54e5669c64a24166d1a55ede46278a3320a7"
    }
}

def merge_incremental_1817(report,photos):
    count=0
    for group in report['groups']:
        for v in group['variants']:
            r=INCREMENTAL_REVIEW_1817.get(v['id'])
            if not r or group['id']!=r['personId']:continue
            if any(v.get(k)!=r[k] for k in ('source','license','width','height')):continue
            if v.get('quarantined') or v.get('soloExcluded') or v.get('synthetic'):continue
            paths=[(photos/(v['id']+suffix),r[key]) for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256'))]
            if not all(p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest()==digest for p,digest in paths):continue
            v.update(sourceMetadataPassed=True,sourceReview='Live source audit 48750169083; exact-byte full-frame composition review',editorialCompositionVerified=True,editorialIdentityConfirmed=False,reviewRequired=True,sha256=r['sha256'],thumbSha256=r['thumbSha256'])
            count+=1
    return count

def merge_part3(report,photos):
    # This reviewed pack is optional for older recovery jobs; no approvals
    # are invented when its exact immutable index is not present.
    index=ROOT/'part3-review'/'full-size-review-index.json'
    if not index.is_file():return 0
    assert hashlib.sha256(index.read_bytes()).hexdigest()==PART3['indexSha256']
    rows={r['id']:r for r in json.loads(index.read_text())['records']}
    assert len(rows)==86 and set(rows)==set(PART3['approved'])|set(PART3['holds'])
    count=0
    for g in report['groups']:
        for v in g['variants']:
            if v['id'] not in PART3['approved']:continue
            r=rows[v['id']]
            if r['personId']!=g['id'] or v.get('sourceMetadataPassed') is not True or r.get('sourceMetadataPassed') is not True:continue
            if any(v.get(k)!=r[k] for k in ('source','license','width','height')):continue
            if any(v.get(k) for k in ('soloExcluded','quarantined','synthetic')):continue
            full=photos/(v['id']+'.jpg');thumb=photos/(v['id']+'-thumb.jpg')
            if not full.is_file() or not thumb.is_file():continue
            if any(hashlib.sha256(p.read_bytes()).hexdigest()!=r[k] for p,k in ((full,'sha256'),(thumb,'thumbSha256'))):continue
            with Image.open(full) as im:
                if im.size!=(r['width'],r['height']) or min(im.size)<1080 or max(im.size)<1920:continue
                im.load()
            with Image.open(thumb) as im:im.verify()
            v.update(sha256=r['sha256'],thumbSha256=r['thumbSha256'],editorialCompositionVerified=True,editorialIdentityConfirmed=False,compositionReview='Individually reviewed downscaled full-frame preview; original and thumbnail bytes verified; no facial identification')
            count+=1
    return count


def load_screen():
    source=ast.parse((ROOT/'catalog/editorial_depicts.py').read_text())
    names={'face','profile','distinct_profile','quality'}
    nodes=[n for n in source.body if (isinstance(n,ast.FunctionDef) and n.name in names) or (isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in names for t in n.targets))]
    env=dict(cv2=cv2,np=np)
    exec(compile(ast.Module(body=nodes,type_ignores=[]),'<catalog screen>','exec'),env)
    return env['quality']
def recover_reviewed_originals(report,photos):
    # Only the independently reviewed originals and exact file hashes from the
    # successful source audit may bypass a known false-positive face detection.
    ledger_path=ROOT/'official-recovery/recovery-source-review.json'
    if not ledger_path.exists():return {}
    records=json.loads(ledger_path.read_text())
    thumb_digests={'p074-v1':'855aa30eaf6f68b8a56c788b30bf4730fbde40826987317a0b6bba8234f4cf89','p028-v1':'7216a43a9d504a50f7009ce7aa6e9773eaad5fadecbb410b917c2525eeb943d1','p092-v3':'e72269e0d776bacf91ca0b4f6d6ad46225a35040d8d7e550c2c6acb1012a3a26'}
    allowed=set(thumb_digests)
    accepted={}
    for row in records:
        ident=row.get('photoId')
        if not (ident in allowed and row.get('sourceMetadataPassed') is True and row.get('recoveryCandidate') is True):continue
        if ident in VISUAL_MULTI or ident in VISUAL_UNCERTAIN:continue
        group=next((g for g in report['groups'] if g['id']==row.get('personId')),None)
        if not group:continue
        v=next((v for v in group['variants']+group['legacy'] if v['id']==ident),None)
        if not v or v.get('quarantined') or v.get('source')!=row.get('source') or v.get('license')!=row.get('liveLicense'):continue
        original=photos/(ident+'.jpg')
        if not original.is_file() or hashlib.sha256(original.read_bytes()).hexdigest()!=row.get('sha256'):continue
        with Image.open(original) as im:
            im.load()
            if im.size!=(row.get('width'),row.get('height')) or min(im.size)<1080 or max(im.size)<1920:continue
        if v in group['legacy']:
            if len(group['variants'])>=5:continue
            group['legacy'].remove(v);group['variants'].append(v)
        thumb=photos/(ident+'-thumb.jpg')
        accepted[ident]=row
        v.update(soloExcluded=False,editorialCompositionVerified=True,editorialIdentityConfirmed=False,sourceMetadataPassed=True,sourceReview='official source audit',reviewRequired=True,sha256=row['sha256'])
        if thumb.is_file() and hashlib.sha256(thumb.read_bytes()).hexdigest()==thumb_digests[ident]:v['thumbSha256']=thumb_digests[ident]
    return accepted

def apply_source_holds(report):
    # Explicit negative source decisions must not remain selectable. Apply
    # narrowly verified source-gap resolutions first; preserve rejected bytes.
    holds=[]
    for g in report['groups']:
        for v in list(g['variants']):
            unresolved=v.get('sourceMetadataPassed') is not True
            flagged=v.get('sourceReview')=='live audit flagged; hold for review'
            requires_reviewed_source=v.get('soloScreen')=='editorial-original-single-person'
            if unresolved and (flagged or requires_reviewed_source):
                g['variants'].remove(v);g['legacy'].append(v)
                v.update(soloExcluded=True,editorialSoloVerified=False,reviewRequired=True,soloScreen='source audit unresolved',reviewReason='Explicit source audit hold')
                holds.append(dict(id=v['id'],personId=g['id'],source=v.get('source'),reason='source audit unresolved'))
    coverage={g['id']:len(g['variants']) for g in report['groups']}
    report.update(coverage=coverage,newPhotos=sum(coverage.values()),legacy=sum(len(g['legacy']) for g in report['groups']),peopleWithNew=sum(n>0 for n in coverage.values()),peopleWithFive=sum(n>=5 for n in coverage.values()),sourceAuditHolds=holds)
    return holds

def merge_source_reviews(report,photos):
    # These are source metadata decisions only, never facial identity approvals.
    rows={}
    for rel,kind in [('strict-source-review/source-review-index.json','live source metadata audit'),('official-recovery/recovery-source-review.json','targeted official source audit')]:
        p=ROOT/rel
        if not p.is_file():continue
        for row in json.loads(p.read_text()):
            key=(row.get('photoId'),row.get('personId'),row.get('source'))
            if row.get('sourceMetadataPassed') is True:
                rows[key]=kind
    for g in report['groups']:
        for v in g['variants']+g['legacy']:
            kind=rows.get((v['id'],g['id'],v.get('source')))
            if kind:
                v.update(sourceMetadataPassed=True,sourceReview=kind,editorialIdentityConfirmed=False,reviewRequired=True)
    full=ROOT/'full-source-audit/source-review-index.json'
    if full.is_file():
        checked={(r['photoId'],r['personId'],r['source']):r for r in json.loads(full.read_text())}
        for g in report['groups']:
            for v in g['variants']+g['legacy']:
                r=checked.get((v['id'],g['id'],v.get('source')))
                if not r:continue
                p=photos/(v['id']+'.jpg')
                if not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=r.get('sha256'):continue
                if r.get('sourceMetadataPassed') is True and not r.get('problems'):
                    v.update(sourceMetadataPassed=True,sourceReview='full live source audit with exact image hash',reviewRequired=True,editorialIdentityConfirmed=False)
                    if not v.get('sourceEvidence'):v['sourceEvidence']=r['sourceStatus']
                elif r.get('problems'):
                    v.update(sourceMetadataPassed=False,sourceReview='live audit flagged; hold for review',reviewRequired=True)
    from resolve_source_gaps_184 import resolve
    report['resolvedSourceGaps184']=resolve(report,photos)
    apply_source_holds(report)
    from reviewed_composition import merge
    report['fullSizeCompositionMerged']=merge(report,photos)
    report['part3CompositionMerged']=merge_part3(report,photos)
    report['part4CompositionMerged']=merge(report,photos,PART4_LEDGER)
    report['part5CompositionMerged']=merge(report,photos,ROOT/'catalog/full_size_composition_part5.json')
    report['incremental1816Merged']=merge_incremental_1816(report,photos)
    report['incremental1817Merged']=merge_incremental_1817(report,photos)
    active=[v for g in report['groups'] for v in g['variants']]

    report['sourceCoverage']=dict(candidates=len(active),metadataConfirmed=sum(v.get('sourceMetadataPassed') is True for v in active),identityConfirmed=sum(v.get('editorialIdentityConfirmed') is True for v in active))
    report['perPersonReviewCoverage']={g['id']:dict(candidates=len(g['variants']),metadataConfirmed=sum(v.get('sourceMetadataPassed') is True for v in g['variants']),missing=max(0,5-len(g['variants']))) for g in report['groups']}
    return report

def merge_reviewed_crops(report,photos,screen,ledger_name='approved_source_crops.json',audit_dir='reviewed-crops'):
    # A crop enters the selectable pool only with the exact source audit,
    # explicit single-subject caption decision and byte-level provenance.
    import shutil
    ledger=ROOT/'catalog'/ledger_name
    audit=ROOT/audit_dir/'crop-source-review.json'
    if not ledger.is_file() or not audit.is_file():return 0
    rows={r['id']:r for r in json.loads(audit.read_text())}
    def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
    added=0
    for decision in json.loads(ledger.read_text())['approved']:
        ident=decision['id'];row=rows.get(ident)
        if not row or row.get('originalId')!=decision['originalId'] or row.get('personId')!=decision['personId']:continue
        if row.get('source')!=decision['source'] or row.get('liveDescription')!=decision['description']:continue
        if row.get('liveLicense')!=row.get('license') or not row.get('sourceCheck','').startswith('license and source name confirmed'):continue
        group=next((g for g in report['groups'] if g['id']==decision['personId']),None)
        if not group:continue
        original=next((v for v in group['legacy']+group['variants'] if v['id']==decision['originalId']),None)
        if not original or original.get('quarantined') or original.get('source')!=decision['source']:continue
        if original.get('license')!=row['license']:continue
        if row.get('originalSha256')!=decision['originalSha256'] or sha(photos/(original['id']+'.jpg'))!=decision['originalSha256']:continue
        full=ROOT/audit_dir/(ident+'.jpg');thumb=ROOT/audit_dir/(ident+'-thumb.jpg')
        if not full.is_file() or not thumb.is_file() or sha(full)!=decision['sha256'] or sha(thumb)!=decision['thumbSha256']:continue
        with Image.open(full) as im:
            if im.size!=(row['width'],row['height']) or screen(im.convert('RGB'),'formal'):continue
        existing=next((v for v in group['variants'] if v['id']==ident),None)
        if not existing and len(group['variants'])>=5:continue
        if any(v.get('source')==decision['source'] for g in report['groups'] for v in g['variants'] if v['id']!=ident):continue
        for p in (full,thumb):shutil.copyfile(p,photos/p.name)
        v=dict(id=ident,asset=True,source=row['source'],license=row['license'],licenseUrl=row['licenseUrl'],author=row.get('liveAuthor') or row.get('author'),width=row['width'],height=row['height'],kind='formal',description=row['liveDescription'],originalId=original['id'],originalSha256=row['originalSha256'],crop=row['crop'],derivative=True,synthetic=False,editDescription=row['editDescription'],soloExcluded=False,soloScreen='editorial-original-single-person',editorialSoloVerified=True,editorialCompositionVerified=True,editorialIdentityConfirmed=False,sourceMetadataPassed=True,sourceReview='single-name source caption and reviewed crop',sourceEvidence='source-single-subject-caption',reviewRequired=True,sha256=decision['sha256'],thumbSha256=decision['thumbSha256'])
        if existing:existing.update(v)
        else:
            group['legacy']=[x for x in group['legacy'] if x['id']!=ident]
            group['variants'].append(v);added+=1
    return added

def merge_linked_crops(report,photos,screen):
    import shutil,urllib.parse
    ledger=ROOT/'catalog/approved_linked_crops.json'
    audit=ROOT/'linked-reviewed-crops/linked-crop-report.json'
    if not ledger.is_file() or not audit.is_file():return 0
    rows={r['id']:r for r in json.loads(audit.read_text()) if 'id' in r}
    def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
    def source_key(s):return urllib.parse.unquote(s or '').replace(' ','_')
    added=0
    for d in json.loads(ledger.read_text())['approved']:
        ident=d['id'];r=rows.get(ident)
        if not r or any(r.get(k)!=d.get(k) for k in ('id','personId','source','referenceSource','referenceDescription','license','author','originalSha256','referenceSha256','sha256','crop','width','height')):continue
        if r.get('matchScore',0)<.92 or not r.get('derivative') or r.get('synthetic') is not False:continue
        if ident in SOURCE_EXCLUDED or ident in VISUAL_MULTI or ident in VISUAL_UNCERTAIN:continue
        full=ROOT/'linked-reviewed-crops'/(ident+'.jpg');thumb=ROOT/'linked-reviewed-crops'/(ident+'-thumb.jpg')
        if not full.is_file() or not thumb.is_file() or sha(full)!=d['sha256'] or sha(thumb)!=d['thumbSha256']:continue
        with Image.open(full) as im:
            if im.size!=(d['width'],d['height']) or min(im.size)<1080 or max(im.size)<1920 or screen(im.convert('RGB'),'formal'):continue
        group=next((g for g in report['groups'] if g['id']==d['personId']),None)
        if not group:continue
        existing=next((v for v in group['variants'] if v['id']==ident),None)
        if not existing and len(group['variants'])>=5:continue
        if any(source_key(v.get('source')) in (source_key(d['source']),source_key(d['referenceSource'])) for g in report['groups'] for v in g['variants'] if v['id']!=ident):continue
        for p in (full,thumb):
            target=photos/p.name
            if p.resolve()!=target.resolve():shutil.copyfile(p,target)
        v=dict(id=ident,asset=True,source=r['source'],referenceSource=r['referenceSource'],license=r['license'],licenseUrl=r['licenseUrl'],author=r['author'],width=r['width'],height=r['height'],kind='formal',description=r['referenceDescription'],originalSha256=r['originalSha256'],referenceSha256=r['referenceSha256'],crop=r['crop'],derivative=True,synthetic=False,editDescription='Native-resolution crop of linked source photo; no generative alteration',soloExcluded=False,soloScreen='editorial-original-single-person',editorialSoloVerified=True,editorialCompositionVerified=True,editorialIdentityConfirmed=False,sourceMetadataPassed=True,sourceReview='Documented named crop, matching original photograph and full-size composition review',sourceEvidence='documented-source-crop-link',reviewRequired=True,sha256=d['sha256'],thumbSha256=d['thumbSha256'])
        if existing:existing.update(v)
        else:
            group['legacy']=[x for x in group['legacy'] if x['id']!=ident]
            group['variants'].append(v);added+=1
    return added

def merge_native_hd(report,photos,screen):
    import shutil,urllib.parse
    ledger=ROOT/'catalog/approved_native_hd.json'
    audit=ROOT/'reviewed-native-hd/native-recovery.json'
    if not ledger.is_file() or not audit.is_file():return 0
    rows={r['id']:r for r in json.loads(audit.read_text())['candidates']}
    def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
    def source_key(s):return urllib.parse.unquote(s or '').replace(' ','_')
    added=0
    for d in json.loads(ledger.read_text())['approved']:
        ident=d['id'];r=rows.get(ident)
        if not r or any(r.get(k)!=d[k] for k in ('id','personId','source','sha256')) or r.get('sourceMetadataPassed') is not True:continue
        if ident in SOURCE_EXCLUDED or ident in VISUAL_MULTI or ident in VISUAL_UNCERTAIN:continue
        group=next((g for g in report['groups'] if g['id']==d['personId']),None)
        if not group:continue
        original=next((v for v in group['legacy'] if v['id']==r['originalId']),None)
        if not original or original.get('quarantined') or original.get('source')!=r['originalSource'] or original.get('license')!=r['license']:continue
        full=ROOT/'reviewed-native-hd'/(ident+'.jpg');thumb=ROOT/'reviewed-native-hd'/(ident+'-thumb.jpg')
        if not full.is_file() or not thumb.is_file() or sha(full)!=d['sha256'] or sha(thumb)!=d['thumbSha256']:continue
        with Image.open(full) as im:
            if im.size!=(r['width'],r['height']) or screen(im.convert('RGB'),'formal'):continue
        existing=next((v for v in group['variants'] if v['id']==ident),None)
        if not existing and len(group['variants'])>=5:continue
        if any(source_key(v.get('source'))==source_key(r['source']) for g in report['groups'] for v in g['variants'] if v['id']!=ident):continue
        for p in (full,thumb):
            target=photos/p.name
            if p.resolve()!=target.resolve():shutil.copyfile(p,target)
        v=dict(id=ident,asset=True,source=r['source'],license=r['license'],licenseUrl=r['licenseUrl'],author=r['author'],width=r['width'],height=r['height'],kind='formal',description=r['description'],originalId=r['originalId'],derivative=bool(r.get('archivedSourceCrop')),synthetic=False,editDescription='Source-published crop' if r.get('archivedSourceCrop') else 'Native source photograph',soloExcluded=False,soloScreen='editorial-original-single-person',editorialSoloVerified=True,editorialCompositionVerified=True,editorialIdentityConfirmed=False,sourceMetadataPassed=True,sourceReview='Live source audit and reviewed native-resolution recovery',sourceEvidence=r['sourceEvidence'],reviewRequired=True,sha256=d['sha256'],thumbSha256=d['thumbSha256'])
        if existing:existing.update(v)
        else:
            group['legacy']=[x for x in group['legacy'] if x['id']!=ident]
            group['variants'].append(v);added+=1
    return added

def merge_verified_bulk_crops(report,photos,screen):
    import shutil,urllib.parse
    directory=ROOT/'bulk-crop-verified'
    ledger=ROOT/'catalog/bulk_crop_selection_184.json'
    audit=directory/'verified.json'
    completed_audit=directory/'bulk-crop-source-audit.json'
    if not ledger.is_file():return 0
    if audit.is_file():
        rows={r['id']:r for r in json.loads(audit.read_text())}
    elif completed_audit.is_file():
        # Reuse the completed independent live audit, instead of downloading
        # the 83 proposal images and re-querying the same sources every build.
        rows={}
        selected={d['id']:d for d in json.loads(ledger.read_text())['selected']}
        independent={d['id']:d for d in json.loads((ROOT/'catalog/bulk_crop_editorial_184.json').read_text())['approved']}
        for r in json.loads(completed_audit.read_text()):
            d=selected.get(r['id']);other=independent.get(r['id'])
            if not d or not other or r.get('status')!='source and crop audit passed' or r.get('sourceMetadataPassed') is not True or r.get('editorialCompositionVerified') is not True:continue
            if any(r.get(k)!=d[k] or r.get(k)!=other[k] for k in ('id','originalId','personId','source','license','originalSha256','sha256','thumbSha256','crop')):continue
            if r.get('evidence')!=other['evidence'] or d['captionPhrase'].casefold() not in r.get('liveDescription','').casefold():continue
            rows[r['id']]=dict(r,captionPhrase=d['captionPhrase'],evidence=d['evidence'],author=r['liveAuthor'],description=r['liveDescription'],synthetic=False,sourceReview='independent live caption, rights, and original-pixel audit')
    else:return 0
    blocked=set(VISUAL_MULTI+VISUAL_UNCERTAIN)|set(SOURCE_EXCLUDED)
    def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
    def key(s):return urllib.parse.unquote(s or '').replace(' ','_')
    added=0
    for d in json.loads(ledger.read_text())['selected']:
        r=rows.get(d['id']);ident=d['id']
        if not r or any(r.get(k)!=d[k] for k in ('id','originalId','personId','source','license','originalSha256','sha256','thumbSha256','crop','captionPhrase','evidence')):continue
        if ident in blocked or r.get('sourceMetadataPassed') is not True or r.get('editorialCompositionVerified') is not True or r.get('synthetic') is not False:continue
        group=next((g for g in report['groups'] if g['id']==d['personId']),None)
        if not group:continue
        original=next((v for v in group['legacy']+group['variants'] if v['id']==d['originalId']),None)
        if not original or original.get('quarantined') or original.get('source')!=d['source'] or original.get('license')!=d['license']:continue
        p=photos/(d['originalId']+'.jpg')
        if not p.is_file() or sha(p)!=d['originalSha256']:continue
        full=directory/(ident+'.jpg');thumb=directory/(ident+'-thumb.jpg')
        if not full.is_file() or not thumb.is_file() or sha(full)!=d['sha256'] or sha(thumb)!=d['thumbSha256']:continue
        with Image.open(full) as im:
            if im.size!=(r['width'],r['height']) or screen(im.convert('RGB'),'formal'):continue
        existing=next((v for v in group['variants'] if v['id']==ident),None)
        if not existing and len(group['variants'])>=5:continue
        if any(key(v.get('source'))==key(r['source']) for g in report['groups'] for v in g['variants'] if v['id']!=ident):continue
        for p in (full,thumb):
            target=photos/p.name
            if p.resolve()!=target.resolve():shutil.copyfile(p,target)
        v=dict(id=ident,asset=True,source=r['source'],license=r['license'],licenseUrl=r['licenseUrl'],author=r['author'],width=r['width'],height=r['height'],kind='formal',date=d['date'],description=r['description'],originalId=d['originalId'],originalSha256=d['originalSha256'],sha256=d['sha256'],thumbSha256=d['thumbSha256'],crop=d['crop'],derivative=True,synthetic=False,editDescription='Native-resolution crop, no synthetic changes',soloExcluded=False,soloScreen='editorial-original-single-person',editorialSoloVerified=True,editorialCompositionVerified=True,editorialIdentityConfirmed=False,sourceMetadataPassed=True,sourceReview=r['sourceReview'],sourceEvidence=d['evidence'],reviewRequired=True)
        if existing:existing.update(v)
        else:
            group['legacy']=[x for x in group['legacy'] if x['id']!=ident]
            group['variants'].append(v);added+=1
    return added

def merge_caption_crops_1811(report,photos,screen):
    import shutil,urllib.parse
    directory=ROOT/'caption-crops-1811'
    audit=directory/'position-crop-report.json'
    ledger=ROOT/'catalog/approved_caption_crops_1811.json'
    if not audit.is_file() or not ledger.is_file():return 0
    rows={r['id']:r for r in json.loads(audit.read_text())}
    blocked=set(VISUAL_MULTI+VISUAL_UNCERTAIN)|set(SOURCE_EXCLUDED)
    def key(s):return urllib.parse.unquote(s or '').replace(' ','_')
    added=0
    for d in json.loads(ledger.read_text())['approved']:
        ident=d['id'];r=rows.get(ident)
        if not r or any(r.get(k)!=v for k,v in d.items()):continue
        if ident in blocked or r.get('status')!='pending visual editorial review' or r.get('derivative') is not True or r.get('synthetic') is not False:continue
        group=next((g for g in report['groups'] if g['id']==d['personId']),None)
        if not group:continue
        original=next((v for v in group['legacy']+group['variants'] if v['id']==d['originalId']),None)
        if not original or original.get('quarantined') or original.get('source')!=d['source'] or original.get('license')!=d['license'] or original.get('description')!=d['referenceDescription']:continue
        existing=next((v for v in group['variants'] if v['id']==ident),None)
        if not existing and len(group['variants'])>=5:continue
        if any(key(v.get('source'))==key(d['source']) for g in report['groups'] for v in g['variants'] if v['id']!=ident):continue
        full=directory/(ident+'.jpg');thumb=directory/(ident+'-thumb.jpg')
        if not full.is_file() or not thumb.is_file():continue
        if hashlib.sha256(full.read_bytes()).hexdigest()!=d['sha256'] or hashlib.sha256(thumb.read_bytes()).hexdigest()!=d['thumbSha256']:continue
        with Image.open(full) as im:
            if im.size!=(d['width'],d['height']) or min(im.size)<1080 or max(im.size)<1920 or screen(im.convert('RGB'),'formal'):continue
        with Image.open(thumb) as im:im.verify()
        for p in (full,thumb):
            shutil.copyfile(p,photos/p.name)
        v=dict(id=ident,asset=True,source=d['source'],license=d['license'],licenseUrl=d['licenseUrl'],author=d['author'],width=d['width'],height=d['height'],kind='formal',description=d['referenceDescription'],originalId=d['originalId'],originalSha256=d['originalSha256'],sha256=d['sha256'],thumbSha256=d['thumbSha256'],crop=d['crop'],derivative=True,synthetic=False,editDescription='Native source crop, explicitly positioned subject in caption; no generative alteration',soloExcluded=False,soloScreen='editorial-original-single-person',editorialSoloVerified=True,editorialCompositionVerified=True,editorialIdentityConfirmed=False,sourceMetadataPassed=True,sourceReview='Live caption and license matched, exact source crop reviewed',sourceEvidence='explicit-caption-position',reviewRequired=True)
        if existing:existing.update(v)
        else:
            group['legacy']=[x for x in group['legacy'] if x['id']!=ident]
            group['variants'].append(v);added+=1
    return added

def approved_screen_cache(report,photos,baseline_path):
    """Reuse a prior successful review only for unchanged, independently approved bytes.

    The caller still applies every current source hold and reruns source merging.
    Any missing, changed, or incomplete evidence falls back to normal screening.
    """
    if not baseline_path.is_file():return set()
    baseline=json.loads(baseline_path.read_text())
    known={(g['id'],v['id']):v for g in baseline['groups'] for v in g['variants']}
    verified=set()
    fields=('source','license','author','width','height','kind')
    for g in report['groups']:
        for v in g['variants']:
            ident=v['id'];old=known.get((g['id'],ident))
            if ident in SOURCE_EXCLUDED or ident in VISUAL_MULTI or ident in VISUAL_UNCERTAIN:continue
            if not old or old.get('sourceMetadataPassed') is not True or old.get('editorialCompositionVerified') is not True:continue
            if old.get('soloScreen')!='single-frontal-no-separate-profile':continue
            if any(old.get(k) or v.get(k) for k in ('soloExcluded','quarantined','synthetic')):continue
            if any(old.get(k)!=v.get(k) for k in fields):continue
            try:
                full=photos/(ident+'.jpg');thumb=photos/(ident+'-thumb.jpg')
                if not old.get('sha256') or not old.get('thumbSha256'):continue
                if hashlib.sha256(full.read_bytes()).hexdigest()!=old['sha256'] or hashlib.sha256(thumb.read_bytes()).hexdigest()!=old['thumbSha256']:continue
                with Image.open(full) as im:
                    if im.size!=(old['width'],old['height']) or min(im.size)<1080 or max(im.size)<1920:continue
                verified.add(ident)
            except (OSError,ValueError,KeyError):
                continue
    return verified

def rescreen(report,photos,screen):
    recovered=recover_reviewed_originals(report,photos)
    cached=approved_screen_cache(report,photos,ROOT/'approved-baseline/catalog-report.json')
    reasons=collections.Counter()
    removed=[]
    for group in report['groups']:
        for v in list(group['variants']):
            try:
                with Image.open(photos/(v['id']+'.jpg')) as im:
                    reason=('source review: '+SOURCE_EXCLUDED[v['id']] if v['id'] in SOURCE_EXCLUDED else 'visual review: additional visible person' if v['id'] in VISUAL_MULTI else 'visual review: uncertain edge/background' if v['id'] in VISUAL_UNCERTAIN else '' if v['id'] in recovered or v['id'] in cached else screen(ImageOps.exif_transpose(im).convert('RGB'),v.get('kind','general')))
            except Exception as e:
                reason='unreadable image'
            v['editorialSoloVerified']=False
            if reason:
                group['variants'].remove(v);group['legacy'].append(v)
                v.update(soloExcluded=True,soloScreen=reason,reviewRequired=True,reviewReason='Solo screening: '+reason)
                removed.append(dict(id=v['id'],personId=group['id'],reason=reason,source=v.get('source')))
                reasons[reason]+=1
            else:
                v.update(soloScreen='single-frontal-no-separate-profile',reviewRequired=True,soloExcluded=False)
                if v['id'] in recovered:
                    v.update(soloScreen='editorial-original-single-person',editorialSoloVerified=True)
                    reasons['source-linked reviewed original recovery']+=1
                elif v['id'] in cached:reasons['exact approved screen cache hit']+=1
                else:reasons['initial single-face pass']+=1
    added_crops=merge_reviewed_crops(report,photos,screen)
    added_crops+=merge_reviewed_crops(report,photos,screen,'approved_source_crops_178.json','reviewed-crops-178')
    if added_crops:reasons['source-linked reviewed crop recovery']+=added_crops
    added_linked=merge_linked_crops(report,photos,screen)
    if added_linked:reasons['documented linked crop recovery']+=added_linked
    added_native=merge_native_hd(report,photos,screen)
    if added_native:reasons['reviewed native resolution recovery']+=added_native
    added_caption=merge_caption_crops_1811(report,photos,screen)
    if added_caption:reasons['reviewed explicit caption crops']+=added_caption
    added_bulk=merge_verified_bulk_crops(report,photos,screen)
    if added_bulk:reasons['reviewed bulk native crops']+=added_bulk
    from checked_photos import merge as merge_checked_photos
    merge_checked_photos(report, photos, set(VISUAL_MULTI + VISUAL_UNCERTAIN) | set(SOURCE_EXCLUDED))
    coverage={g['id']:len(g['variants']) for g in report['groups']}
    report.update(coverage=coverage,newPhotos=sum(coverage.values()),legacy=sum(len(g['legacy']) for g in report['groups']),peopleWithNew=sum(n>0 for n in coverage.values()),peopleWithFive=sum(n>=5 for n in coverage.values()),soloAudit=dict(reasons=dict(reasons),excluded=removed,visualReviewRequired=True))
    return merge_source_reviews(report,photos)
def prepare_derivative(original,destination,box):
    # Crop only when editorially confirmed coordinates are supplied explicitly.
    # No face replacement, no invented details, no upscaling.
    with Image.open(original) as im:
        im=ImageOps.exif_transpose(im).convert('RGB')
        x0,y0,x1,y1=box
        if not (0<=x0<x1<=im.width and 0<=y0<y1<=im.height):raise ValueError('invalid crop')
        im=im.crop(box)
        if min(im.size)<1080 or max(im.size)<1920:raise ValueError('crop resolution')
        im=ImageEnhance.Contrast(im).enhance(1.03)
        im=ImageEnhance.Sharpness(im).enhance(1.08)
        if load_screen()(im):raise ValueError('derivative does not pass solo screen')
        im.save(destination,'JPEG',quality=95)
    return dict(derivative=True,synthetic=False,editDescription='Editorially selected crop; modest contrast and sharpness; no generative alteration',crop=list(box),reviewRequired=True,editorialSoloVerified=False)
def main():
    p=argparse.ArgumentParser();p.add_argument('--catalog',type=pathlib.Path,required=True);p.add_argument('--photos',type=pathlib.Path,required=True);p.add_argument('--out',type=pathlib.Path,required=True);a=p.parse_args()
    a.out.mkdir(parents=True,exist_ok=True)
    data=rescreen(json.loads(a.catalog.read_text()),a.photos,load_screen())
    (a.out/'catalog-report.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
    seed={x['id']:x for x in json.loads((ROOT/'catalog/seed.json').read_text())}
    rows=[dict(id=g['id'],name=seed[g['id']]['name'],screened=len(g['variants']),missing=5-len(g['variants'])) for g in data['groups']]
    (a.out/'coverage.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2))
    for label,photos in [('pass',[v for g in data['groups'] for v in g['variants']]),('excluded',[v for g in data['groups'] for v in g['legacy'] if v.get('soloExcluded')])]:
        for off in range(0,len(photos),16):
            batch=photos[off:off+16];board=Image.new('RGB',(1120,((len(batch)+3)//4)*240),'white');draw=ImageDraw.Draw(board)
            for i,v in enumerate(batch):
                x,y=i%4*280,i//4*240
                try:
                    with Image.open(a.photos/(v['id']+'-thumb.jpg')) as im:
                        t=ImageOps.contain(im.convert('RGB'),(264,210));board.paste(t,(x+(280-t.width)//2,y+4))
                except OSError:pass
                draw.text((x+8,y+220),v['id'],fill='black')
            board.save(a.out/f'{label}-{off//16+1:02}.jpg',quality=90)
    print(dict(screened=data['newPhotos'],missing=740-data['newPhotos'],peopleAtFive=data['peopleWithFive'],reasons=data['soloAudit']['reasons']),flush=True)
if __name__=='__main__':main()
