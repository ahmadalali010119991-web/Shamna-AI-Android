-- Midan production, 2026-12-14. Diagnostic labels only. No outbox writes.
-- Reject concurrent or incompatible definitions. Preserve owner, grants and search_path.
DO $guard$
DECLARE
  prior text;
  bad integer;
BEGIN
  PERFORM set_config('lock_timeout','1s',true);
  SELECT md5(prosrc) INTO STRICT prior FROM pg_proc
  WHERE oid='midan_watchdog.diagnose_signal_v3(text,text,integer)'::regprocedure;
  IF prior='f56c80007deecdb4b519e5465c29752d' THEN
    EXECUTE $new$CREATE OR REPLACE FUNCTION midan_watchdog.diagnose_signal_v3(p_stage text, p_code text, p_http integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT jsonb_build_object('cause',cause,'treatment',treatment,'mode',mode)
 FROM (SELECT
 CASE
 WHEN p_code IN ('published','confirmed','ready','observed','brand_no_candidate') AND coalesce(p_http,200)<400 THEN 'normal'
 WHEN p_code IN ('editorial_excluded','editorial_external_rates_excluded','POLICY_DENIED','PROTECTED_MEDIA','RIGHTS_REVOKED') THEN 'policy_exclusion'
 WHEN p_code IN ('queued','pending','preparing','fetching','submitted') THEN 'in_progress'
 WHEN p_code IN ('queue_overdue','preparation_overdue') THEN 'processing_delay'
 WHEN p_code IN ('unknown','uncertain','submitted_overdue','expired_send_lease','receipt_unknown') THEN 'receipt_unconfirmed'
 WHEN p_code IN ('rate_limited','media_rate_limited','http_429','provider_quota','woop_daily_quota') OR p_http=429 THEN 'rate_limit'
 WHEN p_code IN ('unauthorized','forbidden','unconfigured','auth','permission_denied') OR p_http IN (401,403) THEN 'permission_or_configuration'
 WHEN p_code IN ('storage_error','storage_pressure') THEN 'storage_failure'
 WHEN p_code IN ('over_limit','direct_over_limit','SIZE_LIMIT') THEN 'size_limit'
 WHEN p_code IN ('invalid_file','direct_invalid','DOWNLOAD_INCOMPLETE','MEDIA_MISMATCH') THEN 'invalid_media'
 WHEN p_code IN ('http_404','direct_missing','MESSAGE_NOT_FOUND') OR p_http=404 THEN 'missing_media_or_endpoint'
 WHEN p_code IN ('codec_error','ENCODE_FAILED','ENCODE_TIMEOUT','ENCODE_UNAVAILABLE') THEN 'codec_or_encoding'
 WHEN p_code IN ('expired_preparation_lease','preparation_retry','worker_crashed') THEN 'worker_lease_failure'
 WHEN p_code='multi_video_single_post_required' THEN 'group_integrity_guard'
 WHEN p_code IN ('media_failed','media_retry','media_continue') THEN 'media_failure_unspecified'
 WHEN p_code IN ('http_error','temporary_network','download_timeout','provider_busy') OR p_http>=500 THEN 'remote_failure'
 WHEN p_code IN ('source_stale','heartbeat_stale','cron_failed') THEN 'monitoring_gap'
 WHEN p_code='sending' AND coalesce(p_http,200)<400 THEN 'in_progress'
 WHEN p_code='rejected' THEN 'rejection_unverified'
 ELSE 'unclassified' END cause) c
 CROSS JOIN LATERAL (SELECT CASE cause
 WHEN 'rejection_unverified' THEN 'verify_rejection_evidence_no_resend'
 WHEN 'normal' THEN 'none'
 WHEN 'in_progress' THEN 'observe_until_due'
 WHEN 'processing_delay' THEN 'inspect_existing_dispatch_controller'
 WHEN 'policy_exclusion' THEN 'preserve_policy'
 WHEN 'receipt_unconfirmed' THEN 'reconcile_only_no_resend'
 WHEN 'rate_limit' THEN 'respect_cooldown'
 WHEN 'permission_or_configuration' THEN 'verify_authorized_credentials'
 WHEN 'storage_failure' THEN 'safe_cleanup_and_bounded_retry'
 WHEN 'size_limit' THEN 'select_smaller_quality_or_encode'
 WHEN 'invalid_media' THEN 'validate_and_redownload'
 WHEN 'missing_media_or_endpoint' THEN 'verify_reference_and_authorized_fallback'
 WHEN 'codec_or_encoding' THEN 'compatible_encoding_verify'
 WHEN 'worker_lease_failure' THEN 'recover_expired_lease'
 WHEN 'group_integrity_guard' THEN 'preserve_group_and_prevent_split'
 WHEN 'media_failure_unspecified' THEN 'collect_stage_specific_evidence'
 WHEN 'remote_failure' THEN 'bounded_retry_or_authorized_fallback'
 WHEN 'monitoring_gap' THEN 'verify_service_heartbeat'
 ELSE 'collect_evidence_no_blind_mutation' END treatment,
 CASE WHEN cause='storage_failure' THEN 'local_recovery'
 WHEN cause IN ('normal','in_progress','policy_exclusion','group_integrity_guard') THEN 'no_mutation'
 WHEN cause IN ('receipt_unconfirmed','rate_limit','worker_lease_failure') THEN 'existing_controller'
 ELSE 'diagnostic_only' END mode) d
$function$
$new$;
  ELSIF prior <> '1886ff810865cd516ae5506d4102107f' THEN
    RAISE EXCEPTION 'Unexpected diagnostic revision';
  END IF;
  SELECT failed INTO bad FROM (
    with cases(code,http,expected) as (values ('sending',null,'in_progress'),
    ('rejected',null,'rejection_unverified'),
    ('rejected',429,'rate_limit'),
    ('sending',503,'remote_failure'),
    ('expired_send_lease',null,'receipt_unconfirmed'),
    ('unknown',null,'receipt_unconfirmed'),
    ('uncertain',null,'receipt_unconfirmed'),
    ('queued',null,'in_progress'),
    ('submitted',null,'in_progress'),
    ('RIGHTS_REVOKED',403,'policy_exclusion'),
    ('editorial_excluded',null,'policy_exclusion'),
    ('unauthorized',401,'permission_or_configuration'),
    ('expired_preparation_lease',null,'worker_lease_failure'),
    ('storage_error',null,'storage_failure'),
    ('ready',200,'normal'),
    ('over_limit',null,'size_limit'),
    ('download_timeout',null,'remote_failure'),
    ('http_404',404,'missing_media_or_endpoint'),
    ('worker_crashed',null,'worker_lease_failure'),
    ('media_failed',null,'media_failure_unspecified'),
    ('heartbeat_stale',null,'monitoring_gap'),
    ('other',null,'unclassified')) select count(*) n,count(*) filter(where midan_watchdog.diagnose_signal_v3('facebook_image',code,http)->>'cause' is distinct from expected) failed from cases
  ) t;
  IF bad <> 0 OR midan_watchdog.diagnose_signal_v3('facebook_image','rejected')->>'mode' IS DISTINCT FROM 'diagnostic_only'
    OR midan_watchdog.diagnose_signal_v3('facebook_image','expired_send_lease')->>'treatment' IS DISTINCT FROM 'reconcile_only_no_resend'
  THEN RAISE EXCEPTION 'Diagnostic regression';
  END IF;
END $guard$;
