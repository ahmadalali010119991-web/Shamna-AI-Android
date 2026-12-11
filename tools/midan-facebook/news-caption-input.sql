create view midan_facebook.news_caption_input with (security_barrier=true) as
select n.message_id, j.approved_draft->>'title' as title
from midan_facebook.confirmed_news n
join midan_dispatch.jobs j on j.message_id=n.message_id and j.state='confirmed'
where n.job->>'kind'='news'
and length(j.approved_draft->>'title') between 1 and 600
and not exists (select 1 from midan_dispatch.channel_delete_observation_v2 o where o.message_id=n.message_id and o.withdrawn_at is not null);
revoke all on midan_facebook.news_caption_input from public, anon, authenticated;
grant select on midan_facebook.news_caption_input to midan_dispatch_sender_login_v1;
