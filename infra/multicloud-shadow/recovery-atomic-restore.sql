-- Synthetic only; use the authoritative database clock, not a caller-provided clock.
-- $1 verified checkpoint sequence, $2 owner, $3 epoch. Caller must independently verify freshness and manifest.
WITH authority AS MATERIALIZED (
 SELECT epoch FROM midan_shadow.recovery_lease_v1
 WHERE scope='synthetic-recovery' AND owner=$2 AND epoch=$3::bigint
 AND expires_at>clock_timestamp() FOR UPDATE
), saved AS (
 INSERT INTO midan_shadow.recovered_journal_v1(checkpoint_seq,event_id,destination,message_id,source_version,payload_text,content_hash,restored_state,prior_state)
 SELECT c.checkpoint_seq,j.event_id,j.destination,j.message_id::bigint,j.source_version::bigint,j.payload_text,j.content_hash,'hold',j.state
 FROM authority CROSS JOIN midan_shadow.journal_checkpoint_v1 c
 CROSS JOIN LATERAL jsonb_to_recordset(c.manifest_text::jsonb) AS j(event_id text,destination text,message_id text,source_version text,payload_text text,content_hash text,state text)
 WHERE c.checkpoint_seq=$1::bigint
 ON CONFLICT(checkpoint_seq,event_id,destination) DO UPDATE SET restored_state='hold'
 WHERE recovered_journal_v1.payload_text=EXCLUDED.payload_text
 AND recovered_journal_v1.content_hash=EXCLUDED.content_hash
 AND recovered_journal_v1.message_id=EXCLUDED.message_id
 AND recovered_journal_v1.source_version=EXCLUDED.source_version
 AND recovered_journal_v1.prior_state=EXCLUDED.prior_state
 RETURNING restored_state
)
SELECT count(*)::int AS held_count,count(*) FILTER(WHERE restored_state<>'hold')::int AS sendable_count FROM saved;
-- Match returned count to verified manifest and re-check lease; never publish from this table.
