-- Execute separately as a parameterized prepared statement.
INSERT INTO midan_shadow.snapshot_v1(message_id,source_version,state,content_hash,receipt_id,synthetic)
VALUES($1,$2,$3,$4,$5,true)
ON CONFLICT(message_id) DO UPDATE SET
 source_version=EXCLUDED.source_version,state=EXCLUDED.state,content_hash=EXCLUDED.content_hash,
 receipt_id=EXCLUDED.receipt_id,updated_at=now()
WHERE EXCLUDED.source_version>snapshot_v1.source_version
AND (snapshot_v1.state<>'published' OR
 (EXCLUDED.state='published' AND EXCLUDED.receipt_id IS NOT DISTINCT FROM snapshot_v1.receipt_id))
RETURNING message_id::text,source_version,state;
