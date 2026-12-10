-- Separate disabled-by-default Facebook ledger. Does not change existing tables or Telegram triggers.
begin;
create schema if not exists midan_facebook;
revoke all on schema midan_facebook from public;
create table if not exists midan_facebook.control (
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 baseline_mid bigint not null check(baseline_mid>=0),
 page_daily_limit integer not null default 100 check(page_daily_limit between 1 and 2000),
 buffer_30d_limit integer not null default 250 check(buffer_30d_limit between 0 and 250)
);
insert into midan_facebook.control(id,enabled,baseline_mid)
select true,false,coalesce(max(message_id),0) from midan_dispatch.jobs where state='confirmed'
on conflict(id) do nothing;
create table if not exists midan_facebook.outbox (
 message_id bigint primary key check(message_id>0),
 job jsonb not null,
 state text not null default 'pending' check(state in ('pending','preparing','sending','submitted','published','manual_video','hold','failed','unknown')),
 provider text check(provider in ('woop','buffer')),
 attempt uuid,
 attempted_at timestamptz,
 lease_until timestamptz,
 next_check timestamptz not null default now(),
 checks integer not null default 0,
 provider_id text,
 external_url text,
 diagnostic text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists midan_fb_work_idx on midan_facebook.outbox(state,next_check,message_id);
create index if not exists midan_fb_budget_idx on midan_facebook.outbox(attempted_at,provider);
alter table midan_facebook.control enable row level security;
alter table midan_facebook.outbox enable row level security;
create policy midan_fb_control_sender_read on midan_facebook.control for select to midan_dispatch_sender_login_v1 using(true);
create policy midan_fb_outbox_sender_read on midan_facebook.outbox for select to midan_dispatch_sender_login_v1 using(true);
create policy midan_fb_outbox_sender_insert on midan_facebook.outbox for insert to midan_dispatch_sender_login_v1 with check(true);
create policy midan_fb_outbox_sender_update on midan_facebook.outbox for update to midan_dispatch_sender_login_v1 using(true) with check(true);
-- Only expose immutable, already-confirmed news to the worker; no source credentials.
create view midan_facebook.confirmed_news with (security_barrier=true) as
select j.message_id,
 jsonb_build_object(
 'messageId',j.message_id::text,'confirmed',true,'kind','news',
 'priority',coalesce(j.approved_draft->>'priority','normal'),
 'text',coalesce(j.approved_draft->>'fullText',''),
 'hashtags',case when jsonb_typeof(j.receipt->'hashtags')='array' then j.receipt->'hashtags' else '[]'::jsonb end,
 'hasVideo',coalesce(j.approved_draft->>'hasOriginalVideo','false')='true' or coalesce(j.receipt->>'publicationMode','')='video',
 'mediaKind',coalesce(j.approved_draft->>'sourceMediaKind',''),
 'imageExpected',coalesce(j.receipt->>'publicationMode','')='photo' or coalesce(j.approved_draft->>'sourceMediaKind','')='photo',
 'mediaRightsVerified',coalesce(j.approved_draft->>'mediaRightsVerified','false')='true',
 'expectedCount',case when jsonb_typeof(j.receipt->'finalCardHashes')='array' then jsonb_array_length(j.receipt->'finalCardHashes') else 0 end,
 'images',coalesce((select jsonb_agg('https://midan-archive.midan-khabar.workers.dev/media/final-cards/'||h.value||'.jpg' order by h.ordinality)
   from jsonb_array_elements_text(case when jsonb_typeof(j.receipt->'finalCardHashes')='array' then j.receipt->'finalCardHashes' else '[]'::jsonb end) with ordinality h(value,ordinality)
   where h.value ~ '^[a-f0-9]{64}$'),'[]'::jsonb)
 ) job
from midan_dispatch.jobs j
where j.state='confirmed' and j.message_id is not null and j.receipt->>'message_id'=j.message_id::text
 and j.receipt->'chat'->>'id'='-1004321446340'
 and j.receipt->'chat'->>'type'='channel'
 and coalesce(j.approved_draft->>'editorialApproved','false')='true'
 and not exists(select 1 from midan_dispatch.history h where h.message_id=j.message_id and h.removed_at is not null);
revoke all on all tables in schema midan_facebook from public,anon,authenticated;
grant usage on schema midan_facebook to midan_dispatch_sender_login_v1;
grant select on midan_facebook.control,midan_facebook.confirmed_news to midan_dispatch_sender_login_v1;
grant select,insert,update on midan_facebook.outbox to midan_dispatch_sender_login_v1;
commit;
