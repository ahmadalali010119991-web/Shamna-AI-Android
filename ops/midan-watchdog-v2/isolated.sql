begin;
create temporary table fake_outbox as select * from midan_facebook.outbox where false;
create temporary table fake_samples as select * from midan_watchdog.samples_v2 where false;
create temporary table fake_control as select * from midan_facebook.control where false;
insert into fake_control(id,enabled,page_daily_limit) values(true,true,250);
create unique index fake_id on fake_outbox(message_id);
create unique index fake_link on fake_outbox(external_url) where state='published' and external_url is not null;
insert into fake_outbox(message_id,state,lease_until,studio_attempts,provider,provider_id) values
(1,'preparing',now()-interval '3 min',1,'publer',null),(2,'sending',now()-interval '3 min',1,'publer',null),
(3,'preparing',now()-interval '3 min',15,'publer',null),(4,'preparing',now()+interval '1 min',1,'publer',null),
(5,'preparing',now()-interval '3 min',1,'publer','uncertain'),(6,'submitted',null,1,'publer','uncertain');
create or replace function pg_temp.simulate(agent_name text) returns text language plpgsql set search_path=pg_catalog as $body$
declare t timestamptz:=statement_timestamp(); b int:=floor(extract(epoch from t)/300)::bigint%2016;
h int; d int; p int; until_at timestamptz; cooling boolean; lagged boolean; s jsonb; detail jsonb; action jsonb:='[]'; err text; mode text;
begin
 if agent_name not in ('edge','backup') or not pg_try_advisory_xact_lock(608138,20261301) then return 'busy'; end if;
 if exists(select 1 from pg_temp.fake_samples where agent=agent_name and bucket=b and checked_at>t-interval '5 min') then return 'duplicate';end if;
 select coalesce(max(last_slot)<floor(extract(epoch from t)/60)-4,true) into lagged from midan_facebook.tick_gate;
 with attempts as (
 select provider,attempted_at a from pg_temp.fake_outbox where attempted_at>t-interval '24 hours' and not(coalesce(provider,'')='publer' and state='pending' and provider_id is null and external_url is null and coalesce(diagnostic,'') in ('media_retry','media_rate_limited','preparation_retry','media_continue'))
 union all select 'publer',(x->>'sentAt')::timestamptz from pg_temp.fake_outbox o cross join lateral jsonb_array_elements(case when jsonb_typeof(job#>'{albumProgress,receipts}')='array' then job#>'{albumProgress,receipts}' else '[]' end) x where x->>'attempt' is distinct from o.attempt::text and (x->>'sentAt')::timestamptz>t-interval '24 hours')
 select count(*) filter(where a>t-interval '1h'),count(*),count(*) filter(where provider='publer'),min(a) filter(where provider='publer')+interval '24 hours' into h,d,p,until_at from attempts;
 select exists(select 1 from pg_temp.fake_outbox where diagnostic in ('rate_limited','media_rate_limited') and greatest(updated_at+interval '1 hour',next_check)>t) into cooling;
 mode:=case when not exists(select 1 from pg_temp.fake_control where id and enabled) then 'disabled'
 when cooling then 'cooldown' when h>=25 or d>=(select least(page_daily_limit,250) from midan_facebook.control where id) or p>=36 then 'quota'
 when exists(select 1 from pg_temp.fake_outbox where state='pending' and next_check<t-interval '10 min' and created_at<t-interval '10 min' and attempt is null) then 'due' else 'normal' end;
 if mode<>'disabled' and exists(select 1 from pg_temp.fake_outbox where state in ('preparing','sending') and lease_until<t-interval '1 minute') and pg_try_advisory_xact_lock(-786965123::bigint) then
  with locked as (select message_id,state from pg_temp.fake_outbox where state in ('preparing','sending') and lease_until<t-interval '1 minute' order by lease_until limit 3 for update skip locked),
  fixed as (update pg_temp.fake_outbox o set state=case when o.state='sending' then 'unknown' when provider in ('publer','zernio') and provider_id is null and external_url is null and studio_attempts<12 then 'pending' else 'hold' end,
   diagnostic=case when o.state='sending' then 'expired_send_lease' when provider in ('publer','zernio') and provider_id is null and external_url is null and studio_attempts<12 then 'preparation_retry' else 'expired_preparation_lease' end,
   next_check=greatest(next_check,t+interval '5 min'),lease_until=null,updated_at=t from locked l where o.message_id=l.message_id and o.state=l.state returning o.message_id,o.state)
  select coalesce(jsonb_agg(to_jsonb(fixed)),'[]') into action from fixed;
 end if;

return mode;
end $body$;
select pg_temp.simulate('edge');
select pg_temp.simulate('backup');
do $$begin
 if (select string_agg(state,',' order by message_id) from fake_outbox)<>'pending,unknown,hold,preparing,hold,submitted' then raise exception 'incorrect recovery';end if;
 insert into fake_outbox(message_id,state,external_url) values (7,'published','https://example.invalid/1');
 begin insert into fake_outbox(message_id,state,external_url) values (8,'published','https://example.invalid/1'); raise exception 'duplicate receipt';exception when unique_violation then null;end;
 begin insert into fake_outbox(message_id,state) values(7,'pending');raise exception 'duplicate id';exception when unique_violation then null;end;
end$$;
insert into fake_outbox(message_id,state,attempted_at,provider) select 100+i,'published',now()-interval '2 hours','publer' from generate_series(1,36) i;
select pg_temp.simulate('backup') mode, count(*) n from fake_outbox;
rollback;