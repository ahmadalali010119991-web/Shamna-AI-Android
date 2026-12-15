-- Isolated synthetic archive shadow. This schema is not a D1 replacement.
-- Source-version semantics must be verified before real replication.
CREATE TABLE IF NOT EXISTS midan_archive_shadow_v1 (
  channel_message_id INTEGER PRIMARY KEY CHECK(channel_message_id>0),
  source_version INTEGER NOT NULL CHECK(source_version>0),
  published_at TEXT NOT NULL,
  body TEXT NOT NULL CHECK(json_valid(body)),
  repaired_image TEXT,
  source_photos TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(source_photos) AND json_type(source_photos)='array' AND json_array_length(source_photos)<=30),
  withdrawn INTEGER NOT NULL DEFAULT 0 CHECK(withdrawn IN (0,1)),
  synthetic INTEGER NOT NULL DEFAULT 1 CHECK(synthetic=1),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS midan_archive_shadow_date_idx ON midan_archive_shadow_v1 (published_at,channel_message_id) WHERE withdrawn=0;
CREATE VIEW IF NOT EXISTS midan_archive_shadow_visible_v1 AS
SELECT channel_message_id,source_version,published_at,body,repaired_image,source_photos
FROM midan_archive_shadow_v1 WHERE withdrawn=0;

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
