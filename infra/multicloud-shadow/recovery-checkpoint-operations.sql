-- Separate operations, executed on their named provider.
-- Aiven: single consistent snapshot; bounded staging dataset, not a production backup.
SELECT manifest_text, encode(sha256(convert_to(manifest_text,'UTF8')),'hex') AS manifest_hash,item_count
FROM (SELECT jsonb_agg(to_jsonb(j) ORDER BY event_id,destination)::text AS manifest_text,count(*)::int AS item_count
FROM (SELECT event_id,destination,message_id::text,source_version::text,payload_text,content_hash,state,attempts,acked_at::text FROM midan_shadow.replication_journal_v1 WHERE synthetic) j) m;
-- Prisma: $1 externally assigned checkpoint sequence, $2 exact source manifest, $3 source digest, $4 row count.
INSERT INTO midan_shadow.journal_checkpoint_v1(checkpoint_seq,source_name,manifest_text,manifest_hash,item_count)
VALUES($1,'aiven-synthetic',$2,$3,$4) ON CONFLICT(checkpoint_seq) DO NOTHING RETURNING checkpoint_seq,manifest_hash,item_count;
-- Always read back and compare the manifest, count and digest, including when INSERT returns zero.
SELECT manifest_text,manifest_hash,item_count FROM midan_shadow.journal_checkpoint_v1 WHERE checkpoint_seq=$1;
-- Recovery exclusively into a held, synthetic table. Choose a verified checkpoint; never issue a live send.
INSERT INTO midan_shadow.recovered_journal_v1(checkpoint_seq,event_id,destination,message_id,source_version,payload_text,content_hash,restored_state,prior_state)
SELECT c.checkpoint_seq,j.event_id,j.destination,j.message_id::bigint,j.source_version::bigint,j.payload_text,j.content_hash,'hold',j.state
FROM midan_shadow.journal_checkpoint_v1 c CROSS JOIN LATERAL jsonb_to_recordset(c.manifest_text::jsonb) AS j(event_id text,destination text,message_id text,source_version text,payload_text text,content_hash text,state text)
WHERE c.checkpoint_seq=$1 ON CONFLICT(checkpoint_seq,event_id,destination) DO NOTHING
RETURNING destination,restored_state,prior_state;
-- Verify every restored row and compare the total count and prior states against the manifest.
SELECT event_id,destination,restored_state,prior_state,content_hash,
 encode(sha256(convert_to(payload_text,'UTF8')),'hex')=content_hash AS hash_ok
FROM midan_shadow.recovered_journal_v1 WHERE checkpoint_seq=$1 ORDER BY event_id,destination;
