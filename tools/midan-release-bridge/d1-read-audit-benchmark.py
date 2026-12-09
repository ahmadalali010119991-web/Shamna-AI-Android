import json,sqlite3
from pathlib import Path
sql=json.loads(Path(__file__).with_name('d1-read-audit-queries.json').read_text())
d=sqlite3.connect(':memory:')
d.executescript("""
CREATE TABLE source_candidates(source_key TEXT PRIMARY KEY, source_id TEXT, source_url TEXT, state TEXT);
CREATE INDEX source_candidates_state ON source_candidates(state);
CREATE TABLE candidate_enrichment(source_key TEXT PRIMARY KEY,title TEXT,state TEXT,source_published_at TEXT,text_sha256 TEXT,text_chars INT,paragraph_count INT,images_json TEXT,video_required INT,error TEXT);
CREATE INDEX idx_midan_enrichment_published_jd_v1 ON candidate_enrichment(julianday(source_published_at));
CREATE TABLE candidate_source_payloads(source_key TEXT PRIMARY KEY, paragraphs_json TEXT);
CREATE TABLE candidate_publication_plans(source_key TEXT PRIMARY KEY,text_sha256 TEXT,state TEXT,updated_at TEXT);
CREATE TABLE candidate_image_checks(source_key TEXT,url TEXT,state TEXT,updated_at TEXT,PRIMARY KEY(source_key,url));
WITH RECURSIVE seq(id) AS (SELECT 1 UNION ALL SELECT id+1 FROM seq WHERE id<26000)
INSERT INTO source_candidates SELECT 'sana:'||id,'sana','https://fixture.invalid/'||id,CASE WHEN id%17=0 THEN 'archived' ELSE 'pending' END FROM seq;
INSERT INTO candidate_enrichment SELECT source_key,'title',CASE WHEN rowid%11=0 THEN 'needs_text' ELSE 'ready_for_review' END,
strftime('%Y-%m-%dT%H:%M:%fZ','now',CASE WHEN rowid%100=0 THEN '-'||(rowid%53)||' minutes' ELSE '-14 days' END),
'x',122,1,'["https://fixture.invalid/img/'||rowid||'"]',rowid%6=0,NULL FROM source_candidates;
INSERT INTO candidate_source_payloads SELECT source_key,'["body"]' FROM source_candidates;
INSERT INTO candidate_image_checks SELECT source_key,json_extract(images_json,'$[0]'),'available','2026-01-01' FROM candidate_enrichment WHERE rowid%3=0;
INSERT INTO candidate_publication_plans SELECT source_key,'x','media_required','2025-01-01' FROM candidate_enrichment WHERE rowid%7=0;
""")
bounded="julianday(e.source_published_at) BETWEEN julianday('now','-6 hours') AND julianday('now','+1 minute')"
stamp=d.execute("select strftime('%Y-%m-%dT%H:%M:%fZ','now')").fetchone()[0]
def freeze(q):return q.replace("'now'","'"+stamp+"'")
def run(q):
  n=0
  def tick():
    nonlocal n
    n+=1
    return 0
  d.set_progress_handler(tick,1000)
  r=d.execute(freeze(q)).fetchall()
  d.set_progress_handler(None,0)
  return r,n
for i in range(2):
  original=sql['orig'][i]; candidate=sql['next'][i]; alias=['c','s'][i]
  ref=original.replace(f"WHERE {alias}.state='pending'",f"WHERE {bounded} AND {alias}.state='pending'")
  if i==0: ref=ref.replace('e.source_published_at DESC LIMIT','e.source_published_at DESC,e.source_key ASC LIMIT')
  d.execute('SAVEPOINT perf')
  a,old=run(original)
  d.execute('ROLLBACK TO perf')
  if i==1:
    run(ref); expected=d.execute("select source_key,url,state from candidate_image_checks order by 1,2").fetchall()
  else: expected,_=run(ref)
  d.execute('ROLLBACK TO perf')
  actual,new=run(candidate)
  if i==1: actual=d.execute("select source_key,url,state from candidate_image_checks order by 1,2").fetchall()
  assert actual==expected,(i,len(actual),len(expected))
  assert new<old/3,(i,old,new)
  assert any("idx_midan_enrichment_published_jd_v1" in row[3] for row in d.execute('EXPLAIN QUERY PLAN '+freeze(candidate)))
  d.execute('ROLLBACK TO perf')
  d.execute('RELEASE perf')
  print(i,'SQLite progress ticks (1000 virtual ops):',old,new,'; equivalent fresh outputs',len(actual))
