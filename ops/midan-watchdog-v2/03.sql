create function midan_facebook.observe_recovery_v2(result text) returns void language sql security definer set search_path=pg_catalog as $$
update midan_watchdog.samples_v2 set report=report||jsonb_build_object('wake_result',result) where agent='edge' and checked_at>statement_timestamp()-interval '2 min' and report->>'tick_stale'='true' and not(report ? 'wake_result') and result in ('unavailable','already_running','completed','deferred');
$$;
revoke all on function midan_facebook.observe_recovery_v2(text) from public,anon,authenticated;
grant execute on function midan_facebook.observe_recovery_v2(text) to midan_dispatch_sender_login_v1;