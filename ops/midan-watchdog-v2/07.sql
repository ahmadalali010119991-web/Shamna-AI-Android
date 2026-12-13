create or replace function midan_watchdog.cycle_v2(agent_name text) returns text language plpgsql set search_path=pg_catalog as $body$
declare t timestamptz:=statement_timestamp(); b int:=floor(extract(epoch from t)/300)::bigint%2016;
h int; d int; p int; zh int; zd int; until_at timestamptz; cooling boolean; lagged boolean; s jsonb; detail jsonb; action jsonb:='[]'; err text; mode text;
begin
 if agent_name not in ('edge','backup') or not pg_try_advisory_xact_lock(608139,20261214) then return 'busy'; end if;
 if exists(select 1 from midan_watchdog.samples_v2 where agent=agent_name and bucket=b and checked_at>t-interval '5 min') then return 'duplicate';end if;
 select coalesce(max(last_slot)<floor(extract(epoch from t)/60)-4,true) into lagged from midan_facebook.tick_gate;
 with attempts as (
 select provider,attempted_at a from midan_facebook.outbox where attempted_at>t-interval '24 hours' and not(coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue'))
 union all select 'publer',(x->>'sentAt')::timestamptz from midan_facebook.outbox o cross join lateral jsonb_array_elements(case when jsonb_typeof(job#>'{albumProgress,receipts}')='array' then job#>'{albumProgress,receipts}' else '[]' end) x where x->>'attempt' is distinct from o.attempt::text and (x->>'sentAt')::timestamptz>t-interval '24 hours')
 select count(*) filter(where a>t-interval '1h'),count(*),count(*) filter(where provider='publer'),min(a) filter(where provider='publer')+interval '24 hours' ,count(*) filter(where provider='zernio' and a>t-interval '1 hour'), count(*) filter(where provider='zernio') into h,d,p,until_at,zh,zd from attempts;
 select exists(select 1 from midan_facebook.outbox where diagnostic in ('rate_limited','media_rate_limited') and greatest(updated_at+interval '1 hour',next_check)>t) into cooling;
 mode:=case when not exists(select 1 from midan_facebook.control where id and enabled) then 'disabled'
 when cooling then 'cooldown' when (zh>=25 or zd>=250) and p>=36 then 'quota'
 when exists(select 1 from midan_facebook.outbox where state='pending' and next_check<t-interval '10 min' and created_at<t-interval '10 min' and attempt is null) then 'due' else 'normal' end;
 if mode<>'disabled' and exists(select 1 from midan_facebook.outbox where state in ('preparing','sending') and lease_until<t-interval '1 minute') and pg_try_advisory_xact_lock(1343527822::bigint) then
  with locked as (select message_id,state from midan_facebook.outbox where state in ('preparing','sending') and lease_until<t-interval '1 minute' order by lease_until limit 3 for update skip locked),
  fixed as (update midan_facebook.outbox o set state=case when o.state='sending' then 'unknown' when provider in ('publer','zernio') and provider_id is null and external_url is null and studio_attempts<12 then 'pending' else 'hold' end,
   diagnostic=case when o.state='sending' then 'expired_send_lease' when provider in ('publer','zernio') and provider_id is null and external_url is null and studio_attempts<12 then 'preparation_retry' else 'expired_preparation_lease' end,
   next_check=greatest(next_check,t+interval '5 min'),lease_until=null,updated_at=t from locked l where o.message_id=l.message_id and o.state=l.state returning o.message_id,o.state)
  select coalesce(jsonb_agg(to_jsonb(fixed)),'[]') into action from fixed;
 end if;
 select to_jsonb(v) into s from midan_watchdog.primary_observation_v1 v;
 select jsonb_build_object('stale_receipts',count(*) filter(where state='submitted' and attempted_at<t-interval '30 min'),
 'incomplete',count(*) filter(where state='published' and coalesce(external_url,'') !~ '^https://([a-z0-9-]+[.])*facebook[.]com/[^ ]+'),
 'duplicate_urls',count(external_url)-count(distinct external_url),
 'buffer30',count(*) filter(where provider='buffer' and attempted_at>t-interval '30 days'),
 'postzen_month',count(*) filter(where provider='postzen' and attempted_at>=date_trunc('month',t,'UTC')),
 'woop_day',count(*) filter(where provider='woop' and greatest(updated_at,attempted_at)>t-interval '24 hours'),
 'media_retry',count(*) filter(where state='pending' and diagnostic like 'media%'),
 'oldest_pending',min(created_at) filter(where state='pending'),'last_attempt',max(attempted_at),
 'provider_block',count(*) filter(where diagnostic in ('unauthorized','forbidden','unconfigured','auth','permission_denied') and updated_at>t-interval '24 hours'),
 'recent_verified',count(*) filter(where state='published' and external_url is not null and updated_at>t-interval '24 hours'))
 into detail from midan_facebook.outbox;
 s:=s||detail||jsonb_build_object('mode',mode,'hourly',h,'daily',d,'z_hour',zh,'z_day',zd,'quota_route',case when cooling then 'cooldown' when zh<25 and zd<250 then 'zernio' when p<36 then 'publer' else 'wait' end,'primary_route','zernio','reserve_full',p>=36,'publer',p,'publer_release',until_at,'tick_stale',lagged,'repairs',action,
 'edge_at',(select checked_at from midan_watchdog.primary_heartbeat where singleton),
 'last_intake',(select max(discovered_at) from midan_dispatch.intake_candidates),
 'sources_stale',(select count(*) from midan_dispatch.regional_source_status_v1 where checked_at<t-interval '30 min'),
 'telegram_at',(select max(enqueued_at) from midan_dispatch.jobs where state='confirmed'),
 'telegram_uncertain',(select count(*) from midan_dispatch.jobs where state='uncertain' and enqueued_at>t-interval '24 hours'),
 'video_issues',(select count(*) from midan_dispatch.regional_video_import_v1 where updated_at>t-interval '24 hours' and status not in ('ready','sent') and updated_at<t-interval '20 min'));
 begin
 with expected as (select distinct pol.kind,midan_schedule.slot_at(pol.kind,x) opening from generate_series(date_trunc('hour',t)-interval '25 hours',t,interval '30 minutes') x cross join midan_schedule.policy pol where pol.enabled and x>=pol.activation_at),
 checks as (select e.kind,e.opening,coalesce(a.state,'missing') tg,coalesce(o.state,'missing') fb,o.external_url is not null verified from expected e left join midan_schedule.dispatch a on a.kind=e.kind and a.slot_at=e.opening left join midan_facebook.outbox o on o.message_id=a.receipt_message_id where e.opening between t-interval '24 hours' and t-interval '22 min')
 select s||jsonb_build_object('slots',coalesce(jsonb_agg(to_jsonb(checks) order by opening),'[]')) into s from checks;
 exception when others then s:=s||jsonb_build_object('schedule_error',sqlstate); end;
 begin
 if agent_name='backup' then
 with inputs as materialized (select j.message_id,j.enqueued_at,j.source_key, j.receipt->>'date' epoch,
 (j.source_key like 'private-source99:%' and j.source_url='https://t.me/Private_Source99/'||split_part(j.source_key,':',2)) priv,
 midan_facebook.source_editorial_allowed_v1(j.source_key,j.source_url,j.approved_draft) v1,
 midan_facebook.source_editorial_allowed_v2(j.source_key,j.source_url,j.approved_draft) v2
 from midan_dispatch.jobs j where j.state='confirmed' and j.message_id>4229 and j.enqueued_at>t-interval '75 min' and j.approved_draft->>'editorialApproved'='true'
 and not exists(select 1 from midan_dispatch.history h where h.message_id=j.message_id and h.removed_at is not null) order by enqueued_at desc limit 100)
 select s||jsonb_build_object('v2_saved',count(*) filter(where not v1 and v2),'excluded_sample',(array_agg(i.message_id) filter(where not(v1 or v2)))[:5],
 'private',count(*) filter(where priv),'unexpected_admissions',count(*) filter(where not priv and not(v1 or v2) and o.state='published'),
 'missing_candidates',count(*) filter(where (v1 or v2) and o.message_id is null and i.enqueued_at<t-interval '5 min'),
 'max_wake_seconds',max(case when i.epoch~'^[0-9]{10}$' then round(extract(epoch from o.attempted_at)-i.epoch::bigint) end),
 'db_bytes',pg_database_size(current_database())) into s from inputs i left join midan_facebook.outbox o using(message_id);
 end if;
 exception when others then s:=s||jsonb_build_object('audit_error',sqlstate);end;
 if agent_name='edge' then
 insert into midan_watchdog.primary_heartbeat(singleton,checked_at,version) values(true,t,'audit-v2') on conflict(singleton) do update set checked_at=t,version=excluded.version;
 end if;
 insert into midan_watchdog.samples_v2 values(agent_name,b,t,s) on conflict(agent,bucket) do update set checked_at=t,report=excluded.report;
 return case when lagged then 'tick_stale' else mode end;
exception when others then
 get stacked diagnostics err=returned_sqlstate;
 insert into midan_watchdog.samples_v2 values(agent_name,b,t,jsonb_build_object('error',err)) on conflict(agent,bucket) do update set checked_at=t,report=excluded.report;
 return 'error';
end $body$;

set local lock_timeout='1s';
create or replace function midan_watchdog.release_check_v3(sample jsonb,previous_quota timestamptz,at_time timestamptz,recent_wakes bigint)
returns boolean language sql stable set search_path=pg_catalog as $$
select coalesce(sample->>'mode'='due' and sample->>'tick_stale'='false'
 and (sample->>'publisher_enabled')::boolean and (((sample->>'z_hour')::int<25 and (sample->>'z_day')::int<250) or (sample->>'publer')::int<36)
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
  reason:=case when (s->>'z_day')::int>=250 then 'zernio_day_and_publer_day' else 'zernio_hour_and_publer_day' end;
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
