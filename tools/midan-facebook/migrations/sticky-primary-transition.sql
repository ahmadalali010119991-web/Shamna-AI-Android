-- Applied in production 2026-12-12; no changes to existing rows.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
ALTER TABLE midan_facebook.control ADD COLUMN IF NOT EXISTS zernio_primary_since timestamptz;
COMMIT;
