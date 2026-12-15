-- Isolated synthetic checkpoint store on a separate provider. Never a publication authority.
CREATE SCHEMA IF NOT EXISTS midan_shadow;
CREATE TABLE IF NOT EXISTS midan_shadow.journal_checkpoint_v1 (
 checkpoint_seq bigint PRIMARY KEY CHECK(checkpoint_seq>0),
 source_name text NOT NULL CHECK(source_name='aiven-synthetic'),
 manifest_text text NOT NULL,
 manifest_hash text NOT NULL CHECK(manifest_hash ~ '^[0-9a-f]{64}$'),
 item_count integer NOT NULL CHECK(item_count BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(jsonb_typeof(manifest_text::jsonb)='array'),
 CHECK(jsonb_array_length(manifest_text::jsonb)=item_count),
 CHECK(encode(sha256(convert_to(manifest_text,'UTF8')),'hex')=manifest_hash)
);
CREATE TABLE IF NOT EXISTS midan_shadow.recovered_journal_v1 (
 checkpoint_seq bigint NOT NULL REFERENCES midan_shadow.journal_checkpoint_v1(checkpoint_seq),
 event_id text NOT NULL,
 destination text NOT NULL CHECK(destination IN ('prisma','turso')),
 message_id bigint NOT NULL CHECK(message_id>0),
 source_version bigint NOT NULL CHECK(source_version>0),
 payload_text text NOT NULL,
 content_hash text NOT NULL CHECK(encode(sha256(convert_to(payload_text,'UTF8')),'hex')=content_hash),
 restored_state text NOT NULL CHECK(restored_state='hold'),
 prior_state text NOT NULL CHECK(prior_state IN ('pending','leased','acked','conflict')),
 synthetic boolean NOT NULL DEFAULT true CHECK(synthetic),
 CHECK(payload_text::jsonb @> '{"synthetic":true,"neverPublish":true}'::jsonb),
 PRIMARY KEY(checkpoint_seq,event_id,destination)
);
