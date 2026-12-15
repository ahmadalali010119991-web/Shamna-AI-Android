-- Synthetic-only PostgreSQL snapshot integrity schema.
-- Never use this table as a production publisher or an authoritative fencing service.
CREATE SCHEMA IF NOT EXISTS midan_shadow;
CREATE TABLE IF NOT EXISTS midan_shadow.snapshot_v1 (
 message_id bigint PRIMARY KEY CHECK(message_id>0),
 source_version bigint NOT NULL CHECK(source_version>0),
 state text NOT NULL CHECK(state IN ('pending','preparing','sending','submitted','published','manual_video','hold','failed','unknown')),
 content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 receipt_id text,
 synthetic boolean NOT NULL DEFAULT true CHECK(synthetic),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(state <> 'published' OR (receipt_id IS NOT NULL AND length(receipt_id)>0))
);
