-- Each named operation is a separate parameterized statement.
-- claim: $1 destination, $2 event_id, $3 cryptographically random lease token.
-- The caller chooses a synthetic event; use database time rather than caller timestamps.
UPDATE midan_shadow.replication_journal_v1
SET state='leased',lease_token=$3,lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1
WHERE destination=$1 AND event_id=$2 AND synthetic
AND (state='pending' OR (state='leased' AND lease_until<=clock_timestamp()))
RETURNING event_id,destination,message_id::text,source_version::text,payload_text,content_hash,lease_token,lease_until;
-- ack: $1 destination, $2 event_id, $3 lease token, $4 verified digest.
-- Invoke ONLY after exact destination read-back. If zero rows, do not report success.
UPDATE midan_shadow.replication_journal_v1
SET state='acked',acked_at=clock_timestamp(),lease_token=NULL,lease_until=NULL
WHERE destination=$1 AND event_id=$2 AND state='leased' AND synthetic AND lease_token=$3
AND lease_until>clock_timestamp() AND content_hash=$4
RETURNING destination,event_id,state;
-- conflict: same arguments. Invoke ONLY after a successful destination read returns different bytes.
UPDATE midan_shadow.replication_journal_v1
SET state='conflict',lease_token=NULL,lease_until=NULL
WHERE destination=$1 AND event_id=$2 AND state='leased' AND synthetic AND lease_token=$3
AND lease_until>clock_timestamp() AND content_hash=$4
RETURNING destination,event_id,state;
-- A failure or timeout does not acknowledge the event; its lease expires.
-- Never use an independent journal to authorize publication or override source receipts.
