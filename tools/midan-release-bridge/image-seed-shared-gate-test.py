import sqlite3, json, concurrent.futures, tempfile, threading
from pathlib import Path
sql=json.loads(Path(__file__).with_name('image-seed-shared-gate.json').read_text())
d=sqlite3.connect(':memory:',isolation_level=None)
d.executescript("""
CREATE TABLE source_candidates(source_key TEXT PRIMARY KEY, state TEXT);
CREATE INDEX source_candidates_state ON source_candidates(state);
CREATE TABLE candidate_enrichment(source_key TEXT PRIMARY KEY,state TEXT,source_published_at TEXT,images_json TEXT,error TEXT);
CREATE TABLE candidate_image_checks(source_key TEXT,url TEXT,state TEXT,PRIMARY KEY(source_key,url));
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<26000)
INSERT INTO source_candidates SELECT 'sana:'||i,CASE WHEN i%11=0 THEN 'archived' ELSE 'pending' END FROM n;
INSERT INTO candidate_enrichment SELECT source_key,CASE WHEN rowid%13=0 THEN 'needs_text' ELSE 'ready_for_review' END,
CASE WHEN rowid%19=0 THEN '2026-12-10' ELSE '2025-01-01' END,
json_array('https://fixture.invalid/'||rowid),NULL FROM source_candidates;
INSERT INTO source_candidates VALUES('voice:suhebb0:9','pending'),('voice:other:9','pending');
INSERT INTO candidate_enrichment VALUES('voice:suhebb0:9','blocked','2025-01-01','["old-field"]','field_publisher_integration_required'),('voice:other:9','blocked','2025-01-01','["not-field"]','field_publisher_integration_required');
INSERT INTO candidate_image_checks VALUES('sana:1','https://fixture.invalid/1','available');
"""+sql['ddl'])
def batch(con,ts,fail=False):
    con.execute('BEGIN IMMEDIATE')
    try:
        inserted=con.execute(sql['seed'],[ts]).rowcount
        if fail: raise RuntimeError('simulated batch failure')
        marked=con.execute(sql['mark'],[ts,ts]).rowcount
        con.execute('COMMIT')
        return inserted,marked
    except Exception:
        con.execute('ROLLBACK')
        raise
d.execute('SAVEPOINT original')
d.execute(sql['original'])
result=lambda: d.execute('SELECT * FROM candidate_image_checks ORDER BY 1,2').fetchall()
expected=result()
d.execute('ROLLBACK TO original')
d.execute('RELEASE original')
try: batch(d,1000,True)
except RuntimeError: pass
assert d.execute('SELECT next_at FROM midan_image_seed_gate_v1').fetchone()==(0,)
assert len(result())==1
assert batch(d,1000)==(len(expected)-1,1)
assert result()==expected
assert ('voice:suhebb0:9','old-field','pending') in expected
assert ('sana:1','https://fixture.invalid/1','available') in expected
assert not any(r[1]=='not-field' for r in expected)
ops=0
def tick():
    global ops
    ops+=1
    return 0
d.set_progress_handler(tick,10)
assert batch(d,1899)==(0,0)
d.set_progress_handler(None,0)
assert ops < 25,ops
assert batch(d,1900)==(0,1)
d.execute("INSERT INTO source_candidates VALUES('late:old','pending')")
d.execute("INSERT INTO candidate_enrichment VALUES('late:old','ready_for_review','2025-01-01','[\"late\"]',NULL)")
with tempfile.TemporaryDirectory() as t:
    dest=str(Path(t)/'fixture.db')
    conn=sqlite3.connect(dest); d.backup(conn); conn.close()
    barrier=threading.Barrier(8)
    def contender(_):
        c=sqlite3.connect(dest,isolation_level=None,timeout=10)
        barrier.wait()
        try: return batch(c,2800)
        finally: c.close()
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        outcomes=list(pool.map(contender,range(8)))
    assert sorted(outcomes)==[(0,0)]*7+[(1,1)],outcomes
    c=sqlite3.connect(dest)
    assert c.execute("SELECT state FROM candidate_image_checks WHERE source_key='late:old'").fetchone()==('pending',)
print('PASS: identical image rows',len(expected),'; repeat progress ticks per 10 ops',ops,'; exactly 1 of 8 concurrent workers')
