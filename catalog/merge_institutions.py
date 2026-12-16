"""Bundle only reviewed local institutional images, with immutable provenance."""
import json,pathlib,shutil,re,hashlib
root=pathlib.Path(__file__).resolve().parents[1]
src=root/'institution-input';assets=root/'app/src/main/assets'
ledger=json.loads((root/'catalog/institution_review_1816.json').read_text())
raw=(src/'institution-catalog.json').read_bytes()
assert hashlib.sha256(raw).hexdigest()==ledger['catalogSha256'],'Institution catalog differs from reviewed checkpoint'
rows=json.loads(raw)
approved=set(ledger['approved']);held=set(ledger['holds'])
assert len(approved)==len(ledger['approved']) and not approved&held
seen=set()
for e in rows:
 accepted=[]
 for v in e['variants']:
  ident=v['id']
  assert re.fullmatch(r'b\d{3,5}-v\d{1,3}',ident) and ident not in seen
  seen.add(ident)
  assert ident in approved or ident in held,'Unreviewed asset'
  for suffix,key in (('.jpg','sha256'),('-thumb.jpg','thumbSha256')):
   n=ident+suffix;p=src/'portraits'/n
   assert hashlib.sha256(p.read_bytes()).hexdigest()==v[key],'Reviewed asset bytes differ: '+n
   if ident in approved:shutil.copyfile(p,assets/'portraits'/n)
  if ident in held:continue
  v['editorialCompositionVerified']=True;v['reviewRequired']=False
  if e.get('illustrativeOnly'):v['illustrativeOnly']=True
  if e.get('historicalOnly') or ident in ledger['historicalOnly']:v['historicalOnly']=True
  accepted.append(v)
 e['variants']=accepted
assert seen==approved|held,'Review ledger mismatch'
# Supplemental assets are additive, with exact pinned source hashes.
import sys
if '--supplement' in sys.argv:
 from merge_institution_supplement import merge
 merge(rows,assets,root)
h=assets/'index.html';s=h.read_text();marker='const institutionalCatalog=[]; /* CI_INSTITUTIONS */'
assert marker in s
h.write_text(s.replace(marker,'const institutionalCatalog='+json.dumps(rows,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'; /* CI_INSTITUTIONS */'))
print('Reviewed institutional assets bundled:',len(approved),'withheld:',len(held))
