create or replace view midan_facebook.regional_assets_v2 with (security_barrier=true) as
select j.message_id,j.approved_draft->>'sourceId' source_id,j.approved_draft->>'title' title,
case when c.kind in ('photo','unsupported','album','photos') and c.expires_at>now()
and j.source_key=c.source_id||':'||split_part(j.source_url,'/',5)
and lower(j.source_url)='https://t.me/'||replace(c.source_id,'-','_')||'/'||split_part(j.source_key,':',2)
and j.approved_draft->>'mediaRightsVerified'='true'
and jsonb_array_length(c.media_refs)>0 and not exists(
 select from jsonb_array_elements_text(c.media_refs) u where u is null or length(u) not between 60 and 745 or u !~ '^https://cdn[0-9]{1,2}[.]telesco[.]pe/file/[a-zA-Z0-9_-]+[.]jpg$')
then c.media_refs end refs
from midan_dispatch.jobs j left join midan_dispatch.regional_content_v1 c on c.source_key=j.source_key and c.source_id=j.approved_draft->>'sourceId'
where j.state='confirmed' and j.approved_draft->>'sourceId' in ('alkhabour','nahermedia','euphrats-post')
and not exists(select from midan_dispatch.channel_delete_observation_v2 d where d.message_id=j.message_id and d.withdrawn_at is not null);
revoke all on midan_facebook.regional_assets_v2 from public,anon,authenticated;
grant select on midan_facebook.regional_assets_v2 to midan_dispatch_sender_login_v1;