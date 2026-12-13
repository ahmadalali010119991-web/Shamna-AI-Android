create table midan_watchdog.access_v2(singleton boolean primary key check(singleton),since_at timestamptz not null,seen timestamptz not null,blocked boolean not null,attempt_at timestamptz,delivered boolean not null default false);
alter table midan_watchdog.access_v2 enable row level security;
revoke all on midan_watchdog.access_v2 from public,anon,authenticated;
create function midan_facebook.observe_access_v2(denied boolean) returns void language sql security definer set search_path=pg_catalog as $$
insert into midan_watchdog.access_v2 as a(singleton,since_at,seen,blocked) values(true,now(),now(),denied)
on conflict(singleton) do update set seen=now(),blocked=denied,
since_at=case when a.blocked<>denied or a.seen<now()-interval '18 min' then now() else a.since_at end,
attempt_at=case when not denied then null else a.attempt_at end,delivered=a.delivered and denied;
$$;
create function midan_facebook.reserve_alert_v2() returns boolean language sql security definer set search_path=pg_catalog as $$
update midan_watchdog.access_v2 set attempt_at=now() where singleton and blocked and since_at<now()-interval '20 min' and seen>now()-interval '12 min' and attempt_at is null and not delivered returning true;
$$;
create function midan_facebook.mark_alert_v2() returns void language sql security definer set search_path=pg_catalog as $$
update midan_watchdog.access_v2 set delivered=true where singleton and attempt_at>now()-interval '1 min' and blocked;
$$;
revoke all on function midan_facebook.observe_access_v2(boolean),midan_facebook.reserve_alert_v2(),midan_facebook.mark_alert_v2() from public,anon,authenticated;
grant execute on function midan_facebook.observe_access_v2(boolean),midan_facebook.reserve_alert_v2(),midan_facebook.mark_alert_v2() to midan_dispatch_sender_login_v1;