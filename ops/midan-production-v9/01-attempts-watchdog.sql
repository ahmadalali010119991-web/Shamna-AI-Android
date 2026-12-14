set local lock_timeout='2s';
do $x$ begin if md5(pg_get_viewdef('midan_facebook.quota_outbox_v1'::regclass,true)) is distinct from '9debd10db02f52a0d281f6a6270d5d45' then raise exception 'concurrent quota change';end if;end $x$;
create table midan_facebook.attempt_events_v9(
 seq bigint generated always as identity primary key,logged_at timestamptz not null default clock_timestamp(),message_id bigint not null,attempt uuid not null,provider text,started_at timestamptz,phase text,reason text,receipt text,link text,submission text not null,action text,job_kind text,priority text);
create index on midan_facebook.attempt_events_v9(attempt,seq desc);
create index on midan_facebook.attempt_events_v9(started_at);
revoke all on midan_facebook.attempt_events_v9 from public,anon,authenticated;
create function midan_facebook.log_attempt_event_v9() returns trigger language plpgsql security definer set search_path='' as $f$
begin
 if new.attempt is null then return new;end if;
 if tg_op='UPDATE' and (old.attempt,old.provider,old.state,old.diagnostic,old.provider_id,old.external_url) is not distinct from (new.attempt,new.provider,new.state,new.diagnostic,new.provider_id,new.external_url) then return new;end if;
 insert into midan_facebook.attempt_events_v9(message_id,attempt,provider,started_at,phase,reason,receipt,link,submission,action,job_kind,priority)
 values(new.message_id,new.attempt,new.provider,new.attempted_at,new.state,left(new.diagnostic,140),new.provider_id,new.external_url,
 case when new.state='published' and new.external_url is not null then 'confirmed' when new.state='submitted' then 'accepted' when new.state='preparing' then 'pre_submit' when new.diagnostic='woop_daily_quota' then 'quota_denied' else 'unresolved' end,
 case when new.state='published' then 'closed' when new.state in ('submitted','unknown','sending') then 'verify' when new.state='pending' then 'wait' when new.state='preparing' then 'prepare' else 'review' end,new.job->>'kind',new.job->>'priority');
 return new;
end $f$;
revoke all on function midan_facebook.log_attempt_event_v9() from public,anon,authenticated;
create trigger zz_attempt_event_v9 after insert or update on midan_facebook.outbox for each row execute function midan_facebook.log_attempt_event_v9();
create view midan_facebook.replaced_quota_v9 with (security_barrier=true) as
select distinct on(e.attempt) e.message_id,jsonb_build_object('kind',e.job_kind,'priority',e.priority) job,'historic'::text state,e.provider,e.attempt,e.started_at attempted_at,null::timestamptz lease_until,null::timestamptz next_check,0::integer checks,null::text provider_id,null::text external_url,null::text diagnostic,e.started_at created_at,e.started_at updated_at,0::integer studio_attempts
from midan_facebook.attempt_events_v9 e where e.phase in ('sending','submitted','unknown','published') and e.started_at>now()-interval '32 days'
and not exists(select from midan_facebook.outbox o where o.message_id=e.message_id and (o.attempt=e.attempt or coalesce(o.job#>'{albumProgress,receipts}','[]') @> jsonb_build_array(jsonb_build_object('attempt',e.attempt::text))))
and not exists(select from midan_facebook.denied_attempts_v4 h where h.attempt=e.attempt)
and not exists(select from midan_facebook.video_republish_history_v1 h where h.previous_attempt=e.attempt)
order by e.attempt,e.seq desc;
revoke all on midan_facebook.replaced_quota_v9 from public,anon,authenticated;
grant select on midan_facebook.replaced_quota_v9 to midan_dispatch_sender_login_v1;
create or replace view midan_facebook.quota_outbox_v1 with(security_invoker=true) as SELECT outbox.message_id,
    outbox.job,
    outbox.state,
    outbox.provider,
    outbox.attempt,
    outbox.attempted_at,
    outbox.lease_until,
    outbox.next_check,
    outbox.checks,
    outbox.provider_id,
    outbox.external_url,
    outbox.diagnostic,
    outbox.created_at,
    outbox.updated_at,
    outbox.studio_attempts
   FROM midan_facebook.outbox
UNION ALL
 SELECT r.message_id,
    r.job,
    r.state,
    r.provider,
    r.attempt,
    r.attempted_at,
    r.lease_until,
    r.next_check,
    r.checks,
    r.provider_id,
    r.external_url,
    r.diagnostic,
    r.created_at,
    r.updated_at,
    r.studio_attempts
   FROM midan_facebook.video_republish_history_v1 h
     CROSS JOIN LATERAL jsonb_populate_record(NULL::midan_facebook.outbox, h.outbox_snapshot) r(message_id, job, state, provider, attempt, attempted_at, lease_until, next_check, checks, provider_id, external_url, diagnostic, created_at, updated_at, studio_attempts)
  WHERE NOT (EXISTS ( SELECT 1
           FROM midan_facebook.outbox o
          WHERE o.message_id = h.message_id AND o.attempt = h.previous_attempt))
UNION ALL
 SELECT r.message_id,
    r.job,
    r.state,
    r.provider,
    r.attempt,
    r.attempted_at,
    r.lease_until,
    r.next_check,
    r.checks,
    r.provider_id,
    r.external_url,
    r.diagnostic,
    r.created_at,
    r.updated_at,
    r.studio_attempts
   FROM midan_facebook.denied_attempts_v4 h
     CROSS JOIN LATERAL jsonb_populate_record(NULL::midan_facebook.outbox, h.snapshot) r(message_id, job, state, provider, attempt, attempted_at, lease_until, next_check, checks, provider_id, external_url, diagnostic, created_at, updated_at, studio_attempts)
  WHERE NOT (EXISTS ( SELECT 1
           FROM midan_facebook.outbox o
          WHERE o.message_id = r.message_id AND o.attempt = h.attempt)) union all select * from midan_facebook.replaced_quota_v9;
create table midan_facebook.route_snapshot_v9(id boolean primary key check(id),checked_at timestamptz not null,eligible text[] not null, cooling boolean not null);
revoke all on midan_facebook.route_snapshot_v9 from public,anon,authenticated;
create function midan_facebook.record_routes_v9(routes text[],cool boolean) returns void language plpgsql security definer set search_path='' as $f$
begin
 if session_user not in ('postgres','midan_dispatch_sender_login_v1') or cardinality(routes)>7 or not(routes <@ array['publer','zernio','rizamo','publora','woop','buffer','postzen']) then raise insufficient_privilege; end if;
 insert into midan_facebook.route_snapshot_v9 values(true,clock_timestamp(),routes,cool)
 on conflict(id) do update set checked_at=excluded.checked_at,eligible=excluded.eligible,cooling=excluded.cooling;
end $f$;
revoke all on function midan_facebook.record_routes_v9(text[],boolean) from public,anon,authenticated;
grant execute on function midan_facebook.record_routes_v9(text[],boolean) to midan_dispatch_sender_login_v1;
do $g$ begin if (select md5(prosrc) from pg_proc where proname='cycle_v2' and pronamespace='midan_watchdog'::regnamespace) is distinct from '0ec60554c36f5041cd24ece63ba4f7e1' then raise exception 'stale version';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_watchdog.cycle_v2(agent_name text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare routes text[]; sampled timestamptz; t timestamptz:=statement_timestamp(); b int:=floor(extract(epoch from t)/300)::bigint%2016;
h int; d int; p int; zh int; zd int; until_at timestamptz; cooling boolean; lagged boolean; s jsonb; detail jsonb; action jsonb:='[]'; err text; mode text;
begin
 if agent_name not in ('edge','backup') or not pg_try_advisory_xact_lock(608139,20261214) then return 'busy'; end if;
 if exists(select 1 from midan_watchdog.samples_v2 where agent=agent_name and bucket=b and checked_at>t-interval '5 min') then return 'duplicate';end if;
 select coalesce(max(last_slot)<floor(extract(epoch from t)/60)-4,true) into lagged from midan_facebook.tick_gate;
 with attempts as (
 select provider,attempted_at a from midan_facebook.quota_outbox_v1 where attempted_at>t-interval '24 hours' and not(coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue'))
 union all select 'publer',(x->>'sentAt')::timestamptz from midan_facebook.outbox o cross join lateral jsonb_array_elements(case when jsonb_typeof(job#>'{albumProgress,receipts}')='array' then job#>'{albumProgress,receipts}' else '[]' end) x where x->>'attempt' is distinct from o.attempt::text and (x->>'sentAt')::timestamptz>t-interval '24 hours')
 select count(*) filter(where a>t-interval '1h'),count(*),count(*) filter(where provider='publer'),min(a) filter(where provider='publer')+interval '24 hours' ,count(*) filter(where provider='zernio' and a>t-interval '1 hour'), count(*) filter(where provider='zernio') into h,d,p,until_at,zh,zd from attempts;
 select exists(select 1 from midan_facebook.outbox where diagnostic in ('rate_limited','media_rate_limited') and greatest(updated_at+interval '1 hour',next_check)>t) into cooling;
 select eligible,checked_at into routes,sampled from midan_facebook.route_snapshot_v9 where id and checked_at>t-interval '5 minutes';
 mode:=case when not exists(select 1 from midan_facebook.control where id and enabled) then 'disabled'
 when cooling then 'cooldown' when cardinality(routes)=0 then 'no_eligible_provider'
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
 s:=s||detail||jsonb_build_object('mode',mode,'hourly',h,'daily',d,'z_hour',zh,'z_day',zd,'quota_route',case when cooling then 'cooldown' when routes is null then 'route_snapshot_stale' when cardinality(routes)=0 then 'none_eligible' else routes[1]||'_candidate' end,'primary_route','publer','priority_order',jsonb_build_array('publer','zernio','rizamo','publora','woop','buffer','postzen'),'publer_quota_full',p>=36,'reserve_full',p>=36,'publer',p,'publer_release',until_at,'tick_stale',lagged,'repairs',action,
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
 s:=s||jsonb_build_object('eligible_routes',routes,'routes_sampled_at',sampled,'provider_preflight',(select jsonb_object_agg(provider,jsonb_build_object('state',state,'remaining',remaining,'checked_at',checked_at)) from midan_facebook.external_provider_preflight_v7),'submission_verification',(select count(*) from midan_facebook.outbox where state in ('submitted','unknown'))); 
 if agent_name='edge' then
 insert into midan_watchdog.primary_heartbeat(singleton,checked_at,version) values(true,t,'audit-v2') on conflict(singleton) do update set checked_at=t,version=excluded.version;
 end if;
 insert into midan_watchdog.samples_v2 values(agent_name,b,t,s) on conflict(agent,bucket) do update set checked_at=t,report=excluded.report;
 return case when lagged then 'tick_stale' else mode end;
exception when others then
 get stacked diagnostics err=returned_sqlstate;
 insert into midan_watchdog.samples_v2 values(agent_name,b,t,jsonb_build_object('error',err)) on conflict(agent,bucket) do update set checked_at=t,report=excluded.report;
 return 'error';
end $function$
;