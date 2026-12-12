-- Production migration applied and verified on 2026-12-12.
-- Preserve existing rows, uniqueness, and both legacy providers.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';
ALTER TABLE midan_facebook.outbox
  DROP CONSTRAINT outbox_provider_check,
  ADD CONSTRAINT outbox_provider_check CHECK (provider IN ('woop','buffer','zernio')) NOT VALID;
ALTER TABLE midan_facebook.outbox VALIDATE CONSTRAINT outbox_provider_check;
COMMIT;
