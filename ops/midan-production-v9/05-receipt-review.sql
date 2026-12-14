set local lock_timeout='2s';
create view midan_facebook.receipt_review_v9 with (security_invoker=true) as
select o.message_id,o.provider,o.attempt,o.provider_id,o.attempted_at,o.state,o.next_check,o.checks,
 v.last_status,v.first_complete_at,v.first_payload_at,
 case when o.provider_id is null then 'seek_platform_post'
 when v.first_payload_at is not null then 'check_saved_result'
 when v.first_complete_at is not null then 'complete_no_evidence'
 when v.last_status is null then 'no_observation' else 'wait_provider_evidence' end as evidence,
 false as resend_allowed
from midan_facebook.outbox o left join midan_facebook.provider_job_observation_v6 v
on v.message_id=o.message_id and v.attempt=o.attempt and v.provider=o.provider and v.provider_id=o.provider_id
where o.state in ('submitted','unknown') or (o.state='sending' and o.lease_until<now());
revoke all on midan_facebook.receipt_review_v9 from public,anon,authenticated;
create view midan_facebook.hold_review_v9 with (security_invoker=true) as
select message_id,attempt,provider,updated_at,diagnostic,case 
when diagnostic like '%duplicate%' then 'duplicate'
when diagnostic like '%editorial%' then 'editorial'
when diagnostic like '%withdraw%' or diagnostic like '%unconfirmed%' then 'source_status'
when diagnostic like '%media%' or diagnostic like '%processor%' then 'media'
when diagnostic like '%multi_video%' then 'unsupported_group'
when diagnostic like '%quota%' then 'quota'
when diagnostic like '%reject%' then 'rejected'
else 'investigate' end as category
from midan_facebook.outbox where state='hold';
revoke all on midan_facebook.hold_review_v9 from public,anon,authenticated;