-- Parameterized staging upsert: bind id, version, published_at, body, repaired_image, source_photos, withdrawn, synthetic.
-- Never overwrite newer data or reactivate a tombstone without a separate verified restoration protocol.
INSERT INTO midan_archive_shadow_v1(channel_message_id,source_version,published_at,body,repaired_image,source_photos,withdrawn,synthetic)
VALUES(?,?,?,?,?,?,?,?)
ON CONFLICT(channel_message_id) DO UPDATE SET
 source_version=excluded.source_version,body=excluded.body,published_at=excluded.published_at,
 repaired_image=excluded.repaired_image,source_photos=excluded.source_photos,
 withdrawn=excluded.withdrawn,updated_at=CURRENT_TIMESTAMP
WHERE excluded.source_version>midan_archive_shadow_v1.source_version
AND (midan_archive_shadow_v1.withdrawn=0 OR excluded.withdrawn=1);
