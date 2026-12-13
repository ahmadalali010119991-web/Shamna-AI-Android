set local lock_timeout='1s';
create function midan_watchdog.release_check_v3(sample jsonb,previous_quota timestamptz,at_time timestamptz,recent_wakes bigint)
returns boolean language sql stable set search_path=pg_catalog as $$
select coalesce(sample->>'mode'='due' and sample->>'tick_stale'='false'
 and (sample->>'publisher_enabled')::boolean and (sample->>'hourly')::int<25
 and (sample->>'daily')::int<250 and (sample->>'publer')::int<36
 and (sample->>'provider_block')::int=0 and recent_wakes between 0 and 2
 and previous_quota between at_time-interval '30 minutes' and at_time-interval '2 minutes'
 and (sample->>'last_attempt')::timestamptz<previous_quota,false)
$$;
revoke all on function midan_watchdog.release_check_v3(jsonb,timestamptz,timestamptz,bigint) from public,anon,authenticated;
create or replace function midan_facebook.edge_observe_v2() returns text language plpgsql security definer set search_path=pg_catalog as $$
declare mode_now text; ts timestamptz:=statement_timestamp(); s jsonb; was_quota timestamptz; wakes bigint; reason text;
begin
 mode_now:=midan_watchdog.cycle_v2('edge');
 if mode_now not in ('due','quota') then return mode_now; end if;
 begin
 select report into strict s from midan_watchdog.samples_v2 where agent='edge' and checked_at=ts;
 if mode_now='quota' then
  reason:=case when (s->>'publer')::int>=36 then 'publer_rolling_24h' when (s->>'hourly')::int>=25 then 'page_rolling_hour' else 'page_rolling_day' end;
  update midan_watchdog.samples_v2 set report=report||jsonb_build_object('quota_reason',reason,'publer_confirmed',(select count(*) from midan_facebook.outbox where provider='publer' and state='published' and external_url is not null and attempted_at>ts-interval '24 hours'),'publer_unresolved',(select count(*) from midan_facebook.outbox where provider='publer' and state in ('sending','submitted','unknown') and attempted_at>ts-interval '24 hours')) where agent='edge' and checked_at=ts;
  return mode_now;
 end if;
 select max(checked_at) filter(where report->>'mode'='quota'),count(*) filter(where report?'release_wake') into was_quota,wakes from midan_watchdog.samples_v2 where agent='edge' and checked_at>ts-interval '30 min';
 if midan_watchdog.release_check_v3(s,was_quota,ts,wakes)
 and not exists(select 1 from midan_facebook.outbox where state in ('sending','preparing') or attempted_at>=was_quota)
 and not exists(select 1 from midan_watchdog.access_v2 where blocked)
 and exists(select 1 from midan_facebook.outbox where state='pending' and next_check<=ts and attempt is null and provider_id is null and external_url is null)
 then
 update midan_watchdog.samples_v2 set report=report||jsonb_build_object('release_wake',true) where agent='edge' and checked_at=ts;
 return 'release_wake';
 end if;
 exception when others then return mode_now;
 end;
 return mode_now;
end $$;
create or replace function midan_facebook.observe_recovery_v2(result text) returns void language sql security definer set search_path=pg_catalog as $$
update midan_watchdog.samples_v2 set report=report||jsonb_build_object('wake_result',result) where agent='edge' and checked_at>statement_timestamp()-interval '2 min' and (report->>'tick_stale'='true' or report->>'release_wake'='true') and not(report ? 'wake_result') and result in ('unavailable','already_running','completed','deferred');
$$;