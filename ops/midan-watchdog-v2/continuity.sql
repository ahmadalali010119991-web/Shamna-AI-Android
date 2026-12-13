with data as (
select agent,checked_at,report,lag(checked_at) over(partition by agent order by checked_at) prev
from midan_watchdog.samples_v2 where checked_at>=now()-interval '24 hours 20 minutes'
), x as (
select agent,min(checked_at) first_seen,max(checked_at) last_seen,
count(*) filter(where checked_at>=now()-interval '24 hours') samples,
max(checked_at-prev) filter(where checked_at>=now()-interval '24 hours') max_gap,
count(*) filter(where checked_at>=now()-interval '24 hours' and (not(report ? 'z_hour') or report ?| array['error','audit_error','schedule_error'] or (report->>'tick_stale')::boolean or (report->>'duplicate_urls')::int>0 or (report->>'z_hour')::int>25 or (report->>'z_day')::int>250 or (report->>'publer')::int>36)) issues
from data group by agent)
select *, first_seen<=now()-interval '24 hours' and now()>='2026-12-14T10:50:00Z' and issues=0 and
greatest(now()-last_seen,max_gap)<=case agent when 'edge' then interval '6 minutes' else interval '11 minutes' end continuous_only
from x order by agent;