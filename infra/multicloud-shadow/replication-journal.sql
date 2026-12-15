-- Isolated synthetic-only journal. Not a publisher, not a production source trigger.
CREATE TABLE IF NOT EXISTS midan_shadow.replication_journal_v1 (
 event_id text NOT NULL CHECK(length(event_id) BETWEEN 1 AND 128),
 destination text NOT NULL CHECK(destination IN ('prisma','turso')),
 message_id bigint NOT NULL CHECK(message_id>0),
 source_version bigint NOT NULL CHECK(source_version>0),
 content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'synthetic'='true'),
 payload_text text NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','leased','acked','conflict')),
 lease_token text, lease_until timestamptz, acked_at timestamptz,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 synthetic boolean NOT NULL DEFAULT true CHECK(synthetic),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(event_id,destination),
 UNIQUE(destination,message_id,source_version),
 CHECK((state='leased' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (state<>'leased' AND lease_token IS NULL AND lease_until IS NULL)),
 CHECK((state='acked')=(acked_at IS NOT NULL)),
 CONSTRAINT midan_replication_payload_exact_v1 CHECK(payload_text::jsonb=payload AND encode(sha256(convert_to(payload_text,'UTF8')),'hex')=content_hash)
);
CREATE INDEX IF NOT EXISTS midan_replication_due_idx ON midan_shadow.replication_journal_v1 (destination,state,lease_until,created_at) WHERE state IN ('pending','leased');
