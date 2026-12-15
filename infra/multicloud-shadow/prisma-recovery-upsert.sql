-- Parameterized staging operation. Synthetic records only.
INSERT INTO midan_shadow.recovery_probe(message_id,source_version,content_hash,state,receipt_id)
VALUES($1,$2,$3,$4,$5)
ON CONFLICT(message_id) DO UPDATE SET source_version=EXCLUDED.source_version,
 state=EXCLUDED.state,content_hash=EXCLUDED.content_hash,receipt_id=EXCLUDED.receipt_id,updated_at=now()
WHERE EXCLUDED.source_version>recovery_probe.source_version
AND (recovery_probe.state<>'published' OR (EXCLUDED.state='published' AND EXCLUDED.receipt_id IS NOT DISTINCT FROM recovery_probe.receipt_id))
RETURNING source_version,state;
