set local lock_timeout='900ms';
update midan_facebook.control set page_daily_limit=250 where id and page_daily_limit=500;
create table midan_watchdog.samples_v2(
 agent text not null check(agent in ('edge','backup')),bucket smallint not null check(bucket between 0 and 2015),
 checked_at timestamptz not null, report jsonb not null,primary key(agent,bucket));
revoke all on midan_watchdog.samples_v2 from public,anon,authenticated;
alter table midan_watchdog.samples_v2 enable row level security;
create function midan_watchdog.cycle_v2(agent_name text) returns text language plpgsql set search_path=pg_catalog as $body$
declare t timestamptz:=statement_timestamp(); b int:=floor(extract(epoch from t)/300)::bigint%2016;
h int; d int; p int; until_at timestamptz; cooling boolean; lagged boolean; s jsonb; detail jsonb; action jsonb:='[]'; err text; mode text;
begin
 if agent_name not in ('edge','backup') or not pg_try_advisory_xact_lock(608139,20261214) then return 'busy'; end if;
 if exists(select 1 from midan_watchdog.samples_v2 where agent=agent_name and bucket=b and checked_at>t-interval '5 min') then return 'duplicate';end if;
 select coalesce(max(last_slot)<floor(extract(epoch from t)/60)-4,true) into lagged from midan_facebook.tick_gate;
 with attempts as (
 select provider,attempted_at a from midan_facebook.outbox where attempted_at>t-interval '24 hours' and not(coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue'))
 union all select 'publer',(x->>'sentAt')::timestamptz from midan_facebook.outbox o cross join lateral jsonb_array_elements(case when jsonb_typeof(job#>'{albumProgress,receipts}')='array' then job#>'{albumProgress,receipts}' else '[]' end) x where x->>'attempt' is distinct from o.attempt::text and (x->>'sentAt')::timestamptz>t-interval '24 hours')
 select count(*) filter(where a>t-interval '1h'),count(*),count(*) filter(where provider='publer'),min(a) filter(where provider='publer')+interval '24 hours' into h,d,p,until_at from attempts;
 select exists(select 1 from midan_facebook.outbox where diagnostic in ('rate_limited','media_rate_limited') and greatest(updated_at+interval '1 hour',next_check)>t) into cooling;
 mode:=case when not exists(select 1 from midan_facebook.control where id and enabled) then 'disabled'
 when cooling then 'cooldown' when h>=25 or d>=(select least(page_daily_limit,250) from midan_facebook.control where id) or p>=36 then 'quota'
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
 s:=s||detail||jsonb_build_object('mode',mode,'hourly',h,'daily',d,'publer',p,'publer_release',until_at,'tick_stale',lagged,'repairs',action,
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
revoke all on function midan_watchdog.cycle_v2(text) from public,anon,authenticated;
create function midan_facebook.edge_observe_v2() returns text language sql security definer set search_path=pg_catalog as $$select midan_watchdog.cycle_v2('edge')$$;
revoke all on function midan_facebook.edge_observe_v2() from public,anon,authenticated;
grant execute on function midan_facebook.edge_observe_v2() to midan_dispatch_sender_login_v1;
CREATE OR REPLACE FUNCTION midan_watchdog.observe_backup()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_now timestamptz := clock_timestamp();
  v_data jsonb;
begin
  if not pg_try_advisory_xact_lock(608139, 20261213) then return; end if;
  select jsonb_build_object(
    'mode','observe_only',
    'publisher_enabled',(select enabled from midan_facebook.control where id=true),
    'stored_daily_limit',(select page_daily_limit from midan_facebook.control where id=true),
    'pending',count(*) filter (where state='pending'),
    'submitted',count(*) filter (where state='submitted'),
    'submitted_due',count(*) filter (where state='submitted' and next_check<=v_now),
    'hold',count(*) filter (where state='hold'),
    'failed',count(*) filter (where state='failed'),
    'unknown',count(*) filter (where state='unknown'),
    'expired_lease',count(*) filter (where lease_until<v_now and state not in ('published','hold','failed')),
    'attempted_rows_1h',count(*) filter (where attempted_at>=v_now-interval '1 hour'),
    'attempted_rows_24h',count(*) filter (where attempted_at>=v_now-interval '24 hours'),
    'last_published_record_update',max(updated_at) filter (where state='published'),
    'primary_heartbeat_at',(select checked_at from midan_watchdog.primary_heartbeat where singleton),
    'primary_heartbeat_status',coalesce((select case when checked_at>v_now-interval '15 minutes' then 'fresh' else 'stale' end from midan_watchdog.primary_heartbeat where singleton),'not_connected')
  ) into v_data from midan_facebook.outbox;
  insert into midan_watchdog.backup_snapshot(singleton,checked_at,snapshot) values(true,v_now,v_data)
  on conflict(singleton) do update set checked_at=excluded.checked_at,snapshot=excluded.snapshot,successful_checks=midan_watchdog.backup_snapshot.successful_checks+1;
  perform midan_watchdog.cycle_v2('backup');
end;
$function$
;