"""Apply explicit, id-specific editorial decisions while preserving all assets."""
import json,pathlib,collections
ROOT=pathlib.Path(__file__).resolve().parents[1]
def apply_review(report,ledger_path=None):
 ledger=json.loads((ledger_path or ROOT/'catalog/editorial_review_167.json').read_text())
 decisions={x['photoId']:x for x in ledger['decisions']}
 aliases={x['photoId']:x for x in ledger['aliases']}
 kinds={x['photoId']:x['kind'] for x in ledger.get('kindOverrides',[])}
 moved=0;quarantined=0
 for group in report['groups']:
  for v in group['variants']+group['legacy']:
   if v['id'] in kinds:v['kind']=kinds[v['id']]
   if v['id'] in aliases:
    x=aliases[v['id']];v['sourceName']=x['sourceName'];v['sourceEvidence']='source-name-variant';v['reviewRequired']=True
  for v in list(group['variants']):
   if v['id'] not in decisions:continue
   x=decisions[v['id']];group['variants'].remove(v);group['legacy'].append(v);moved+=1
  for v in group['legacy']:
   if v['id'] in decisions:
    x=decisions[v['id']];v['reviewReason']=x['note'];v['reviewRequired']=True;v['reviewDecision']=x['decision']
    if x['decision']=='quarantine':v['quarantined']=True;quarantined+=1
 report.update(newPhotos=sum(len(x['variants']) for x in report['groups']),legacy=sum(len(x['legacy']) for x in report['groups']),peopleWithNew=sum(bool(x['variants']) for x in report['groups']),peopleWithFive=sum(len(x['variants'])>=5 for x in report['groups']),coverage={x['id']:len(x['variants']) for x in report['groups']},editorialReview={'movedThisRun':moved,'quarantined':quarantined,'ledgerVersion':ledger['version']})
 return report
if __name__=='__main__':
 import argparse
 q=argparse.ArgumentParser();q.add_argument('input',type=pathlib.Path);q.add_argument('output',type=pathlib.Path);args=q.parse_args()
 d=apply_review(json.loads(args.input.read_text()));args.output.write_text(json.dumps(d,ensure_ascii=False,indent=2));print({k:d[k] for k in ('newPhotos','legacy','peopleWithNew','peopleWithFive','editorialReview')})
