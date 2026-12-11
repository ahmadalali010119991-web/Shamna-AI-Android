begin;
alter table midan_facebook.outbox add column if not exists studio_attempts integer not null default 0 check(studio_attempts between 0 and 1000);
create or replace view midan_facebook.studio_news_input with (security_barrier=true) as
select n.message_id, j.approved_draft->>'title' as title
from midan_facebook.confirmed_news n
join midan_dispatch.jobs j on j.message_id=n.message_id and j.state='confirmed'
where n.job->>'kind'='news' and jsonb_typeof(n.job->'images')='array'
and jsonb_array_length(n.job->'images')=0 and coalesce(n.job->>'imageExpected','false')='false'
and coalesce(n.job->>'hasVideo','false')='false'
and length(j.approved_draft->>'title') between 1 and 600
and not exists(select 1 from midan_dispatch.channel_delete_observation_v2 o where o.message_id=n.message_id and o.withdrawn_at is not null);
revoke all on midan_facebook.studio_news_input from public,anon,authenticated;
grant select on midan_facebook.studio_news_input to midan_dispatch_sender_login_v1;
create table if not exists midan_facebook.studio_probe (id boolean primary key default true check(id),state text not null default 'pending' check(state in ('pending','running','ok','failed')),started_at timestamptz,completed_at timestamptz,image_sha text,width integer,height integer,diagnostic text,cache_reused boolean);
alter table midan_facebook.studio_probe enable row level security;
revoke all on midan_facebook.studio_probe from public,anon,authenticated;
create policy midan_fb_studio_probe_sender on midan_facebook.studio_probe for all to midan_dispatch_sender_login_v1 using(true) with check(true);
grant select,insert,update on midan_facebook.studio_probe to midan_dispatch_sender_login_v1;
commit;