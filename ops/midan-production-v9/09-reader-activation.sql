CREATE OR REPLACE FUNCTION midan_dispatch.regional_reader_candidates_v2(p_since timestamp with time zone)
 RETURNS TABLE(source_key text, source_id text, channel text, peer_id text, message_id integer, published_at timestamp with time zone, source_evidence_sha256 text, direct_state text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT c.source_key,c.source_id,pin.channel,pin.peer_id,regexp_replace(c.source_key,'^.*:','')::integer,c.published_at,c.evidence_sha256,
 CASE WHEN jsonb_array_length(c.media_refs)=0 THEN 'direct_missing' WHEN i.status='over_limit' THEN 'direct_over_limit' ELSE 'direct_invalid' END
 FROM midan_dispatch.regional_content_v1 c
 JOIN midan_dispatch.regional_source_registry_v1 r USING(source_id)
 JOIN midan_dispatch.facebook_video_source_permissions_v1 p USING(source_id)
 JOIN midan_dispatch.regional_reader_source_pins_v2 pin ON pin.source_id=c.source_id AND pin.channel=lower(r.channel)
 LEFT JOIN midan_dispatch.regional_video_import_v1 i ON i.source_key=c.source_key AND i.position=1
 LEFT JOIN midan_dispatch.regional_video_recovery_v1 a ON a.source_key=c.source_key
 WHERE current_user='postgres' AND p_since IS NOT NULL AND r.enabled AND p.enabled
 AND p.attested_at IS NOT NULL AND length(coalesce(p.evidence,''))>0
 AND c.kind='video' AND c.expires_at>now() AND (c.published_at>=greatest(p_since,now()-interval '6 hours') or (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.published_at>=greatest(r.updated_at,now()-interval '6 hours'))) AND c.published_at<=now()+interval '1 minute'
 AND c.source_key ~ '^(isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[1-9][0-9]{0,8}$'
 AND c.source_key<>'voice:suhebb0:49500'
 AND jsonb_typeof(c.media_refs)='array' AND jsonb_array_length(c.media_refs)<=1
 AND length(c.observed_text) BETWEEN 10 AND 30000
 AND ((jsonb_array_length(c.media_refs)=0 AND i.source_key IS NULL AND a.state IN ('retry','skipped') AND a.attempts>=1)
 OR (jsonb_array_length(c.media_refs)=1 AND i.status IN ('invalid_file','http_404','http_error','unavailable','over_limit') AND i.attempts>=1 AND i.sha256 IS NULL AND i.bytes IS NULL))
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_import_v1 t WHERE t.source_key=c.source_key AND (t.position<>1 OR t.status IN ('ready','fetching')))
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_recovery_v1 t WHERE t.source_key=c.source_key AND t.state='fetching')
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_exclusions_v2 e WHERE e.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_jobs_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_jobs_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_expectations_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_ready_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_groups_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.video_delivery_registry_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.outbox o WHERE o.job->>'sourceKey'=c.source_key OR o.job->'videoRegistry'->>'sourceKey'=c.source_key)
 AND ((c.source_id='isfmoisy' AND r.channel='ISFMOISY' and c.published_at>=r.updated_at) OR (true  AND midan_facebook.editorial_allowed_v2(jsonb_build_object('title',split_part(c.observed_text,chr(10),1),'fullText',c.observed_text))
 AND midan_dispatch.public_editorial_reason_v2(c.source_id,null,c.observed_text) IS NULL
 AND NOT midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
))
 AND NOT midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 AND NOT midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
$function$
;
create or replace function midan_dispatch.reader_v10(op text,b jsonb) returns jsonb language plpgsql security definer set search_path='' as $f$
declare c record;j midan_dispatch.regional_reader_jobs_v2%rowtype;z midan_dispatch.regional_reader_control_v2%rowtype;ch text:=b->>'channel';m jsonb;proof jsonb;lim int;cost int; 
begin
 if session_user not in ('postgres','midan_dispatch_sender_login_v1') then raise insufficient_privilege;end if;
 select * into z from midan_dispatch.regional_reader_control_v2 where singleton;
 if op in ('allow','pin','save_pin') then
  if op='pin' and not pg_try_advisory_xact_lock(517061911) then return null;end if;
  select r.source_id,lower(r.channel) as handle into c from midan_dispatch.regional_source_registry_v1 r join midan_dispatch.facebook_video_source_permissions_v1 p using(source_id)
   left join midan_dispatch.reader_pin_schedule_v10 s on s.channel=lower(r.channel)
   where r.enabled and p.enabled and p.basis='owner_attestation' and p.attested_at<=now() and length(p.evidence)>0
    and not exists(select from midan_dispatch.regional_reader_source_pins_v2 t where t.source_id=r.source_id)
    and (case when op='pin' then coalesce(s.next_at<=now(),true) else lower(r.channel)=ch and s.next_at>now() end)
   order by (r.source_id='isfmoisy') desc,r.source_id limit 1;
  if not found then return null;end if;
  if op='pin' then
   insert into midan_dispatch.reader_pin_schedule_v10 values(c.handle,now()+interval '60 minutes') on conflict(channel) do update set next_at=excluded.next_at;
  elsif op='save_pin' then
   insert into midan_dispatch.regional_reader_source_pins_v2(source_id,channel,peer_id,verified_at,evidence) values(c.source_id,c.handle,b->>'peerId',now(),'Read-only Telegram getEntity. Public broadcast, current handle and restriction flags verified by signed reader v10') on conflict do nothing;
  end if;
  return jsonb_build_object('channel',c.handle);
 end if;
 if not coalesce(z.enabled,false) then return null;end if;
 if op='claim' then
  if not pg_try_advisory_xact_lock(517061912) or not pg_try_advisory_xact_lock(517061913) then return null;end if;
  update midan_dispatch.regional_reader_jobs_v2 set state='failed',updated_at=now() where state='leased' and lease_expires_at<=now();
  select * into j from midan_dispatch.regional_reader_jobs_v2 where state='leased' limit 1;
  if not found then
   select v.*,coalesce(x.attempts,0) as spent,coalesce(i.attempts,0)+coalesce(a.attempts,0) as direct into c
   from midan_dispatch.regional_reader_candidates_v2(z.activated_at) v
   left join midan_dispatch.reader_retry_v10 x using(source_key)
   left join midan_dispatch.regional_video_import_v1 i on i.source_key=v.source_key and i.position=1
   left join midan_dispatch.regional_video_recovery_v1 a on a.source_key=v.source_key
   where coalesce(x.next_at<=now(),true) and coalesce(x.attempts,0)+coalesce(i.attempts,0)+coalesce(a.attempts,0)<5
    and not exists(select from midan_dispatch.regional_reader_jobs_v2 old where old.source_key=v.source_key and old.state in ('staged','excluded'))
   order by (v.source_id='isfmoisy') desc,v.published_at desc limit 1;
   if not found then return null;end if;
   insert into midan_dispatch.regional_reader_jobs_v2 as prev(job_id,source_key,source_id,channel,peer_id,message_id,published_at,source_evidence_sha256,direct_state,state,activated_at,lease_expires_at)
   values(gen_random_uuid(),c.source_key,c.source_id,c.channel,c.peer_id,c.message_id,c.published_at,c.source_evidence_sha256,c.direct_state,'leased',z.activated_at,now()+interval '9 minutes')
   on conflict(source_key) do update set job_id=excluded.job_id,started_at=now(),updated_at=now(),state='leased',lease_expires_at=excluded.lease_expires_at,direct_state=excluded.direct_state,activated_at=excluded.activated_at where prev.state='failed' and prev.source_evidence_sha256=excluded.source_evidence_sha256 and prev.peer_id=excluded.peer_id returning * into j;
   if not found then return null;end if;
   insert into midan_dispatch.reader_retry_v10 as old values(c.source_key,1,now()+interval '2 minutes',null)
    on conflict(source_key) do update set attempts=old.attempts+1,next_at=now()+interval '2 minutes';
  end if;
 else
  select * into j from midan_dispatch.regional_reader_jobs_v2 where job_id=(b->>'id')::uuid and state='leased' and lease_expires_at>now() for update;
  if not found then return null;end if;
 end if;
 if op='fail' then
  update midan_dispatch.regional_reader_jobs_v2 set state=case when b->>'code'='410' then 'excluded' else 'failed' end,updated_at=now() where job_id=j.job_id;
  update midan_dispatch.reader_retry_v10 set last_code=left(b->>'code',30),next_at=now()+interval '2 minutes'*attempts where source_key=j.source_key;
  return jsonb_build_object('state','closed');
 end if;
 if op='stage' then
  perform pg_advisory_xact_lock(517061912);perform pg_advisory_xact_lock(517061913);
  perform 1 from midan_dispatch.regional_content_v1 where source_key=j.source_key for update;
 end if;
 m:=midan_dispatch.regional_reader_load_policy_v2(j.job_id);
 if m is null then return null;end if;
 if j.source_id='isfmoisy' then m:=jsonb_set(m,'{activatedAt}',to_jsonb((select floor(extract(epoch from least(j.activated_at,r.updated_at))*1000)::bigint from midan_dispatch.regional_source_registry_v1 r where r.source_id=j.source_id)));end if;
 if op in ('claim','policy') then return m;end if;
 if op<>'stage' then return null;end if;
 proof:=b->'proof';
 if (proof->>'jobId'=j.job_id::text and proof->>'sourceKey'=j.source_key and proof->>'sourceId'=j.source_id and proof->>'peerId'=j.peer_id and proof->>'messageId'=j.message_id::text and proof->>'documentId' ~ '^[1-9][0-9]{0,19}$' and proof->>'sha256' ~ '^[a-f0-9]{64}$' and (proof->>'bytes')::int between 64 and 67108864 and (proof->>'duration')::numeric>0 and (proof->>'width')::int>0 and (proof->>'height')::int>0 and jsonb_typeof(proof->'audio')='boolean') is not true then raise exception 'invalid proof';end if;
 if (select coalesce(sum(bytes),0) from midan_dispatch.regional_video_import_v1 where expires_at>now())+(proof->>'bytes')::int>83886080 then return null;end if;
 insert into midan_dispatch.reader_proof_v10 values(j.job_id,proof,now());
 insert into midan_dispatch.regional_video_import_v1 as i(source_key,position,ref_hash,lease,attempts,retry_at,status,sha256,bytes,expires_at)
 values(j.source_key,1,encode(sha256(convert_to('reader-v10:'||j.job_id::text||':'||j.source_evidence_sha256,'UTF8')),'hex'),j.job_id,1,now()+interval '15 minutes','ready',proof->>'sha256',(proof->>'bytes')::int,now()+interval '6 hours')
 on conflict(source_key,position) do update set ref_hash=excluded.ref_hash,lease=excluded.lease,attempts=i.attempts+1,updated_at=now(),status='ready',sha256=excluded.sha256,bytes=excluded.bytes,expires_at=excluded.expires_at where i.status not in ('ready','fetching') and i.sha256 is null;
 if not found then raise exception 'import changed';end if;
 update midan_dispatch.regional_reader_jobs_v2 set state='staged',updated_at=now() where job_id=j.job_id;
 update midan_dispatch.regional_video_recovery_v1 set state='skipped',updated_at=now() where source_key=j.source_key and state='retry';
 return jsonb_build_object('state','staged');
end $f$;
revoke all on function midan_dispatch.reader_v10(text,jsonb) from public,anon,authenticated;
grant execute on function midan_dispatch.reader_v10(text,jsonb) to midan_dispatch_sender_login_v1;
update midan_dispatch.regional_reader_control_v2 set enabled=true,activated_at=now() where singleton and not enabled;