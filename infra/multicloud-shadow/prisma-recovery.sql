-- Synthetic-only schema; not wired into the live sender.
CREATE SCHEMA IF NOT EXISTS midan_shadow;
CREATE TABLE IF NOT EXISTS midan_shadow.recovery_probe (
 message_id bigint PRIMARY KEY CHECK(message_id>0),
 source_version bigint NOT NULL CHECK(source_version>0),
 content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 state text NOT NULL CHECK(state IN ('pending','hold','published')),
 receipt_id text,
 synthetic boolean NOT NULL DEFAULT true CHECK(synthetic),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(state <> 'published' OR (receipt_id IS NOT NULL AND length(trim(receipt_id))>0))
);
