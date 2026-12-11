begin;
create table if not exists midan_facebook.scheduled_receipts (
 message_id bigint primary key check(message_id>0),
 attempt uuid not null unique,
 kind text not null check(kind in ('fx','gold','fuel','awareness')),
 caption text not null check(length(caption) between 1 and 1024),
 photo_file_id text not null check(photo_file_id ~ '^[A-Za-z0-9_-]{20,300}$'),
 photo_unique_id text not null check(photo_unique_id ~ '^[A-Za-z0-9_-]{1,120}$'),
 photo_bytes integer not null check(photo_bytes between 1 and 8388608),
 captured_at timestamptz not null default now()
);
alter table midan_facebook.scheduled_receipts enable row level security;
revoke all on midan_facebook.scheduled_receipts from public,anon,authenticated;
create policy midan_fb_schedule_sender_read on midan_facebook.scheduled_receipts for select to midan_dispatch_sender_login_v1 using(true);
grant select on midan_facebook.scheduled_receipts to midan_dispatch_sender_login_v1;

-- Called exclusively after the existing Telegram confirmation accepts a real receipt.
-- An optional Facebook mirror failure never changes the Telegram confirmation result.
create function midan_facebook.capture_schedule_receipt(p_attempt uuid,p_receipt jsonb)
returns void language sql security definer set search_path='' as $$
 insert into midan_facebook.scheduled_receipts(message_id,attempt,kind,caption,photo_file_id,photo_unique_id,photo_bytes)
 select d.receipt_message_id,d.attempt,d.kind,p_receipt->>'caption',p->>'file_id',p->>'file_unique_id',(p->>'file_size')::integer
 from midan_schedule.dispatch d
 cross join lateral (
  select x.p from jsonb_array_elements(case when jsonb_typeof(p_receipt->'photo')='array' then p_receipt->'photo' else '[]'::jsonb end) as x(p)
  where x.p->>'file_id' ~ '^[A-Za-z0-9_-]{20,300}$'
    and x.p->>'file_unique_id' ~ '^[A-Za-z0-9_-]{1,120}$'
    and case when x.p->>'file_size' ~ '^[1-9][0-9]{0,6}$' then (x.p->>'file_size')::integer between 1 and 8388608 else false end
  order by case when x.p->>'file_size' ~ '^[1-9][0-9]{0,6}$' then (x.p->>'file_size')::integer else 0 end desc limit 1
 ) x
 where d.attempt=p_attempt and d.state='sent' and d.receipt_message_id::text=p_receipt->>'message_id'
 and p_receipt#>>'{chat,id}'='-1004321446340' and p_receipt#>>'{chat,username}'='maydan_alkhabar' and p_receipt#>>'{chat,type}'='channel'
 and length(p_receipt->>'caption') between 1 and 1024
 on conflict do nothing;
$$;
revoke all on function midan_facebook.capture_schedule_receipt(uuid,jsonb) from public,anon,authenticated,midan_dispatch_sender_login_v1;
create or replace function midan_schedule.assets_confirm_v1(token uuid, receipt jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare ok boolean;
begin
 if not exists(select 1 from midan_schedule.dispatch where attempt=token and kind in ('fx','gold','fuel')) then return false; end if;
 ok:=midan_schedule.confirm(token,receipt);
 if ok then begin perform midan_facebook.capture_schedule_receipt(token,receipt); exception when others then null; end; end if;
 return ok;
end;
$$;
create or replace function midan_schedule.confirm_awareness_v1(p_attempt uuid,p_receipt jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare ok boolean;
begin
 if not exists(select 1 from midan_schedule.dispatch where attempt=p_attempt and kind='awareness') then return false; end if;
 ok:=midan_schedule.confirm(p_attempt,p_receipt);
 if ok then begin perform midan_facebook.capture_schedule_receipt(p_attempt,p_receipt); exception when others then null; end; end if;
 return ok;
end;
$$;
revoke all on function midan_schedule.assets_confirm_v1(uuid,jsonb),midan_schedule.confirm_awareness_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function midan_schedule.assets_confirm_v1(uuid,jsonb),midan_schedule.confirm_awareness_v1(uuid,jsonb) to midan_dispatch_sender_login_v1;

create view midan_facebook.confirmed_items with (security_barrier=true) as
select message_id,job from midan_facebook.confirmed_news
union all
select s.message_id,jsonb_build_object(
 'messageId',s.message_id::text,'confirmed',true,'kind',case when s.kind='awareness' then 'awareness' else 'rates' end,
 'priority','high','text',s.caption,
 'hashtags',case when s.kind='awareness' then jsonb_build_array('#ميدان_الخبر') else jsonb_build_array('#ميدان_الخبر','#حاسبة_الليرة') end,
 'hasVideo',false,'mediaKind','photo','imageExpected',true,'mediaRightsVerified',true,'expectedCount',1,
 'images',jsonb_build_array('https://publisher.internal/internal/facebook-scheduled-photo/'||s.message_id)
)
from midan_facebook.scheduled_receipts s
join midan_schedule.dispatch d on d.attempt=s.attempt and d.receipt_message_id=s.message_id and d.state='sent' and d.kind=s.kind
where (s.kind='awareness' and s.captured_at>now()-interval '24 hours' or s.kind in ('fx','gold','fuel') and d.asset_expires_at>now() and s.captured_at>now()-interval '30 minutes')
and not exists(select 1 from midan_facebook.confirmed_news n where n.message_id=s.message_id)
and not exists(select 1 from midan_dispatch.history h where h.message_id=s.message_id and h.removed_at is not null)
and not exists(select 1 from midan_dispatch.channel_delete_observation_v2 o where o.message_id=s.message_id and o.withdrawn_at is not null);
revoke all on midan_facebook.confirmed_items from public,anon,authenticated;
grant select on midan_facebook.confirmed_items to midan_dispatch_sender_login_v1;

create table midan_facebook.media_probe (
 id boolean primary key default true check(id),
 requested_at timestamptz not null default now(),
 started_at timestamptz,
 completed_at timestamptz,
 state text not null default 'pending' check(state in ('pending','running','draft_verified','failed','unknown')),
 asset_id text,
 draft_id text,
 diagnostic text,
 rates_http integer,
 rates_mime text,
 awareness_http integer,
 awareness_mime text
);
alter table midan_facebook.media_probe enable row level security;
revoke all on midan_facebook.media_probe from public,anon,authenticated;
create policy midan_fb_media_probe_sender on midan_facebook.media_probe for all to midan_dispatch_sender_login_v1 using(true) with check(true);
grant select,insert,update on midan_facebook.media_probe to midan_dispatch_sender_login_v1;
commit;