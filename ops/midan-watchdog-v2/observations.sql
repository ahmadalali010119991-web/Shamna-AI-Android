select now() checked, (select to_timestamp(last_slot*60) from midan_facebook.tick_gate) tick, 
(select max(checked_at) from midan_watchdog.primary_heartbeat) heartbeat,
(select max(checked_at) from midan_watchdog.backup_snapshot) backup,
(select jsonb_build_object('checked_at',seen,'blocked',blocked) from midan_watchdog.access_v2 where singleton) credential_probe,
(select count(*) from midan_dispatch.jobs where enqueued_at>='2026-12-13 10:10:08+00' and state='confirmed') confirmed_since_first_beat,
(select jsonb_object_agg(state,n) from (select state,count(*) n from midan_facebook.outbox group by state)t) state_counts,
(select jsonb_agg(jsonb_build_object('agent',agent,'checked',checked_at,'mode',report->>'mode','tick_stale',report->'tick_stale','error',report->'error','duplicates',report->'duplicate_urls','intake',report->'last_intake','slots',report->'slots') order by checked_at) from midan_watchdog.samples_v2 where checked_at>now()-interval '20 min') samples