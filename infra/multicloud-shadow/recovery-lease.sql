-- Synthetic lease coordination only. Does not grant authority to send real posts.
CREATE TABLE IF NOT EXISTS midan_shadow.recovery_lease_v1 (
 scope text PRIMARY KEY CHECK(scope='synthetic-recovery'),
 owner text NOT NULL CHECK(owner IN ('primary-probe','backup-probe')),
 epoch bigint NOT NULL CHECK(epoch>0),
 expires_at timestamptz NOT NULL,
 synthetic boolean NOT NULL DEFAULT true CHECK(synthetic)
);
-- Acquire only if expired, with database time and a monotonically increasing epoch; $1 owner.
INSERT INTO midan_shadow.recovery_lease_v1(scope,owner,epoch,expires_at)
VALUES('synthetic-recovery',$1,1,clock_timestamp()+interval '60 seconds')
ON CONFLICT(scope) DO UPDATE SET owner=EXCLUDED.owner,epoch=recovery_lease_v1.epoch+1,expires_at=EXCLUDED.expires_at
WHERE recovery_lease_v1.expires_at<=clock_timestamp()
RETURNING owner,epoch::text,expires_at;
-- Verify owner and epoch using authoritative DB time, never an old local copy; $1 owner, $2 epoch.
SELECT EXISTS(SELECT 1 FROM midan_shadow.recovery_lease_v1 WHERE scope='synthetic-recovery' AND owner=$1 AND epoch=$2::bigint AND expires_at>clock_timestamp()) AS valid;
-- Failure to access authority = hold, not permission to publish.
-- Production requires an enforced fencing mechanism at the actual side-effect boundary,
-- reconciliation of provider receipts, and proof the former sender cannot send.
