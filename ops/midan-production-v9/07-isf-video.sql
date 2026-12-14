set local lock_timeout='2s';
do $g$ begin if (select pg_get_constraintdef(oid) from pg_constraint where conrelid='midan_facebook.video_delivery_registry_v1'::regclass and conname='video_delivery_registry_v1_source_key_check') is distinct from $old$CHECK ((source_key ~ '^(private-source99|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$'::text))$old$ then raise exception 'concurrent constraint change';end if;end$g$;
alter table midan_facebook.video_delivery_registry_v1 drop constraint video_delivery_registry_v1_source_key_check,add constraint video_delivery_registry_v1_source_key_check CHECK ((source_key ~ '^(private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$'::text));
do $g$ begin if (select pg_get_constraintdef(oid) from pg_constraint where conrelid='midan_facebook.regional_video_jobs_v1'::regclass and conname='regional_video_jobs_v1_source_key_check') is distinct from $old$CHECK ((source_key ~ '^(nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[1-9][0-9]{0,11}$'::text))$old$ then raise exception 'concurrent constraint change';end if;end$g$;
alter table midan_facebook.regional_video_jobs_v1 drop constraint regional_video_jobs_v1_source_key_check,add constraint regional_video_jobs_v1_source_key_check CHECK ((source_key ~ '^(isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[1-9][0-9]{0,11}$'::text));
do $g$ begin if (select pg_get_constraintdef(oid) from pg_constraint where conrelid='midan_dispatch.facebook_video_source_permissions_v1'::regclass and conname='facebook_video_source_permissions_v1_source_id_check') is distinct from $old$CHECK ((source_id = ANY (ARRAY['nahermedia'::text, 'alkhabour'::text, 'euphrats-post'::text, 'd24net'::text, 'suhebb0'::text])))$old$ then raise exception 'concurrent constraint change';end if;end$g$;
alter table midan_dispatch.facebook_video_source_permissions_v1 drop constraint facebook_video_source_permissions_v1_source_id_check,add constraint facebook_video_source_permissions_v1_source_id_check CHECK ((source_id = ANY (ARRAY['isfmoisy'::text, 'nahermedia'::text, 'alkhabour'::text, 'euphrats-post'::text, 'd24net'::text, 'suhebb0'::text])));
insert into midan_dispatch.facebook_video_source_permissions_v1(source_id,enabled,basis,evidence,attested_at) values('isfmoisy',true,'owner_attestation','2026-12-14. Project owner expressly confirmed permission to republish videos from https://t.me/ISFMOISY on Midan destinations. Preserve original attribution and existing marks. No public domain claim.',clock_timestamp());
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.claim_missing_regional_video_v1()'::regprocedure)) is distinct from '94d4c1691402d3977ff9921356bd15ba' then raise exception 'concurrent change claim_missing_regional_video_v1';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_dispatch.claim_missing_regional_video_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x record; tok uuid:=gen_random_uuid(); begin
 if session_user not in ('postgres','midan_dispatch_sender_login_v1') then raise insufficient_privilege;end if;
 if not pg_try_advisory_xact_lock(517061913) then return null;end if;
 update midan_dispatch.regional_video_recovery_v1 set state='skipped',updated_at=now() where state='fetching' and next_at<=now() and attempts>=5;
 select c.source_key,c.published_at,r.channel,coalesce((select e.expected_count from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=c.source_key),1) expected_count into x from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id)
 left join midan_dispatch.regional_video_recovery_v1 a using(source_key)
 where r.enabled and (c.source_id in ('nahermedia','d24net','euphrats-post','alkhabour','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) and c.kind='video' and not exists(select 1 from midan_dispatch.regional_video_exclusions_v2 e where e.source_key=c.source_key) and (c.media_refs='[]'::jsonb or exists(select 1 from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=c.source_key and jsonb_array_length(c.media_refs)<e.expected_count)) and c.expires_at>now()
 and c.published_at>=greatest(timestamptz '2026-12-13 07:00:00+03',now()-interval '24 hours')
 and (a.source_key is null or (a.state in ('retry','fetching') and a.attempts<5 and a.next_at<=now()))
 order by coalesce(a.attempts,0),c.published_at limit 1;
 if not found then return null;end if;
 insert into midan_dispatch.regional_video_recovery_v1 as a(source_key,attempts,state,lease,next_at) values(x.source_key,1,'fetching',tok,now()+interval '2 minutes')
 on conflict(source_key) do update set attempts=a.attempts+1,state='fetching',lease=tok,next_at=now()+interval '2 minutes',updated_at=now();
 return jsonb_build_object('sourceKey',x.source_key,'channel',x.channel,'mid',regexp_replace(x.source_key,'^.*:',''),'publishedAt',x.published_at,'lease',tok,'expectedCount',x.expected_count);
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.claim_regional_video_import_v1()'::regprocedure)) is distinct from '4f3cd8428415400faf1e8c340285d7fe' then raise exception 'concurrent change claim_regional_video_import_v1';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_dispatch.claim_regional_video_import_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare item record; token uuid:=gen_random_uuid(); begin
 if not pg_try_advisory_xact_lock(517061912) then return null; end if;
 delete from midan_dispatch.regional_video_import_v1 where updated_at<now()-interval '3 days';
 if exists(select 1 from midan_dispatch.regional_video_import_v1 where status='fetching' and retry_at>now()) or
 (select coalesce(sum(bytes),0) from midan_dispatch.regional_video_import_v1 where expires_at>now())> 80*1024*1024 then return null; end if;
 select c.source_key, v.ord::int as pos,v.url,encode(sha256(convert_to(v.url,'UTF8')),'hex') as h into item
 from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id)
 cross join lateral jsonb_array_elements_text(c.media_refs) with ordinality v(url,ord)
 left join midan_dispatch.regional_video_import_v1 t on t.source_key=c.source_key and t.position=v.ord
 where r.enabled and (c.source_id in ('nahermedia','alkhabour','euphrats-post','d24net','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) and c.kind='video' and not exists(select 1 from midan_dispatch.regional_video_exclusions_v2 e where e.source_key=c.source_key) and not exists(select 1 from midan_dispatch.regional_ref_refresh_v3 z where z.source_key=c.source_key and z.state='fetching' and z.next_at>now()) and not exists(select 1 from midan_dispatch.regional_storage_recovery_clock_v2 k where k.source_key=c.source_key and k.position=v.ord and t.status in ('storage_error','fetching') and k.recovered_at is null and k.deadline_at<=now()) and c.expires_at>now()
 and NOT (c.source_id='alekhbariahsy' AND c.published_at>=timestamptz '2026-12-06 05:07:43+00') and c.published_at between least(now()-interval '6 hours',case when now() < timestamptz '2026-12-14 00:00:00+03' then timestamptz '2026-12-13 07:00:00+03' else now()-interval '6 hours' end) and now()+interval '1 minute'
 and (t.source_key is null or (t.status='ready' and t.expires_at<=now() and exists(select 1 from midan_facebook.regional_video_jobs_v1 j join midan_facebook.outbox o on o.message_id=j.delivery_id where j.source_key=c.source_key and j.position=t.position and o.state='pending' and o.provider_id is null and o.external_url is null)) or
 (t.status<>'ready' and t.attempts<5 and t.retry_at<=now()))
 order by coalesce(t.attempts,0),c.published_at desc,v.ord limit 1;
 if not found then return null; end if;
 insert into midan_dispatch.regional_video_import_v1 as t(source_key,position,ref_hash,lease,attempts,retry_at,status)
 values(item.source_key,item.pos,item.h,token,1,now()+interval '2 minutes','fetching')
 on conflict(source_key,position) do update set ref_hash=excluded.ref_hash,lease=excluded.lease,attempts=case when t.status='ready' and t.expires_at<=now() then 1 else t.attempts+1 end,retry_at=excluded.retry_at,status='fetching',sha256=null,bytes=null,expires_at=null,updated_at=now();
 return jsonb_build_object('key',item.source_key,'pos',item.pos,'url',item.url,'lease',token);
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.regional_ref_refresh_candidates_v3()'::regprocedure)) is distinct from '7a56ecd682b20ed5f577e36b40e11b8d' then raise exception 'concurrent change regional_ref_refresh_candidates_v3';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_dispatch.regional_ref_refresh_candidates_v3()
 RETURNS TABLE(source_key text, channel text, message_id text, published_at timestamp with time zone, ref_hash text, evidence_hash text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT c.source_key,r.channel,regexp_replace(c.source_key,'^.*:',''),c.published_at,i.ref_hash,c.evidence_sha256
 FROM midan_dispatch.regional_content_v1 c
 JOIN midan_dispatch.regional_source_registry_v1 r USING(source_id)
 JOIN midan_dispatch.facebook_video_source_permissions_v1 p USING(source_id)
 JOIN midan_dispatch.regional_video_import_v1 i ON i.source_key=c.source_key AND i.position=1
 JOIN midan_dispatch.regional_import_attempt_evidence_v3 ev ON ev.lease=i.lease AND ev.outcome='http_404' AND ev.http_status=404
 WHERE current_user='postgres' AND r.enabled AND p.enabled AND p.attested_at IS NOT NULL AND length(coalesce(p.evidence,''))>0
 AND (c.source_id IN ('nahermedia','d24net','euphrats-post','alkhabour','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) AND c.kind='video'
 AND c.published_at>=now()-interval '6 hours' AND c.published_at<=now()+interval '1 minute' AND c.expires_at>now()
 AND c.source_key<>'voice:suhebb0:49500' AND c.source_key ~ '^(isfmoisy|nahermedia|d24net|euphrats-post|alkhabour|voice:suhebb0):[1-9][0-9]{0,11}$'
 AND r.channel ~* '^(ISFMOISY|nahermedia|D24net|Euphrats_post|alkhabour|suhebb0)$'
 AND jsonb_typeof(c.media_refs)='array' AND jsonb_array_length(c.media_refs)=1
 AND i.status='http_404' AND i.attempts<5 AND i.sha256 IS NULL AND i.bytes IS NULL AND i.reserve_lease IS NULL
 AND i.ref_hash=encode(sha256(convert_to(c.media_refs->>0,'UTF8')),'hex')
 AND ev.recorded_at>now()-interval '10 minutes'
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_exclusions_v2 e WHERE e.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_import_v1 t WHERE t.source_key=c.source_key AND t.position<>1)
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_reader_jobs_v2 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_jobs_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_jobs_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_expectations_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_ready_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_groups_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.video_delivery_registry_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.outbox o WHERE o.job->>'sourceKey'=c.source_key OR o.job->'videoRegistry'->>'sourceKey'=c.source_key)
$function$
;
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.exhausted_prepublication_video_candidates_v4()'::regprocedure)) is distinct from 'bedac6022bf2238bd6d444877c3dd7af' then raise exception 'concurrent change exhausted_prepublication_video_candidates_v4';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_dispatch.exhausted_prepublication_video_candidates_v4()
 RETURNS TABLE(source_key text, reason text, attempts integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 WITH evidence AS (
 SELECT c.source_key,
 CASE WHEN i.status='http_429' THEN 'rate_limit_recovery_exhausted' WHEN i.status='fetching' THEN 'fetch_lease_exhausted' WHEN i.source_key IS NOT NULL THEN 'download_recovery_exhausted' ELSE 'reference_recovery_exhausted' END reason,
 coalesce(i.attempts,a.attempts) attempts
 FROM midan_dispatch.regional_content_v1 c
 LEFT JOIN midan_dispatch.regional_video_import_v1 i ON i.source_key=c.source_key AND i.position=1
 LEFT JOIN midan_dispatch.regional_video_recovery_v1 a ON a.source_key=c.source_key
 WHERE current_user='postgres' AND c.kind='video' AND c.source_key<>'voice:suhebb0:49500'
 AND c.source_id IN ('isfmoisy','nahermedia','alkhabour','euphrats-post','d24net','suhebb0')
 AND jsonb_typeof(c.media_refs)='array' AND jsonb_array_length(c.media_refs)<=1
 AND (
  (i.attempts>=5 AND i.retry_at<=now() AND i.sha256 IS NULL AND i.bytes IS NULL AND i.reserve_lease IS NULL
   AND (i.status IN ('http_429','fetching') OR (i.status IN ('http_404','http_error','invalid_file','over_limit','unavailable') AND (c.published_at<=now()-interval '6 hours' OR EXISTS(SELECT 1 FROM midan_dispatch.regional_reader_jobs_v2 j WHERE j.source_key=c.source_key AND j.state='excluded')))))
  OR (i.source_key IS NULL AND jsonb_array_length(c.media_refs)=0 AND a.attempts>=5 AND (a.state='skipped' OR (a.state='fetching' AND a.next_at<=now())) AND (c.published_at<=now()-interval '6 hours' OR EXISTS(SELECT 1 FROM midan_dispatch.regional_reader_jobs_v2 j WHERE j.source_key=c.source_key AND j.state='excluded')))
 )
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_import_v1 t WHERE t.source_key=c.source_key AND (t.position<>1 OR t.status='ready' OR (t.status='fetching' AND t.retry_at>now()) OR t.sha256 IS NOT NULL OR t.bytes IS NOT NULL OR t.reserve_lease IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_recovery_v1 t WHERE t.source_key=c.source_key AND t.state='fetching' AND t.next_at>now())
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_ref_refresh_v3 z WHERE z.source_key=c.source_key AND z.state='fetching' AND z.next_at>now())
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_reader_jobs_v2 j WHERE j.source_key=c.source_key AND j.state IN ('leased','staged'))
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.regional_video_exclusions_v2 e WHERE e.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_jobs_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_jobs_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_expectations_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_group_ready_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.regional_video_groups_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.video_delivery_registry_v1 j WHERE j.source_key=c.source_key)
 AND NOT EXISTS(SELECT 1 FROM midan_facebook.outbox o WHERE o.job->>'sourceKey'=c.source_key OR o.job->'videoRegistry'->>'sourceKey'=c.source_key)
 ) SELECT evidence.source_key,evidence.reason,evidence.attempts FROM evidence
$function$
;
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.wake_regional_import_v1()'::regprocedure)) is distinct from 'b656f05522495ae6924b151d14be4295' then raise exception 'concurrent change wake_regional_import_v1';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_dispatch.wake_regional_import_v1()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n bigint; begin
 delete from midan_dispatch.regional_video_reserve_v1 where expires_at<=now();
 if not exists(select 1 from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id)
 cross join lateral jsonb_array_elements_text(c.media_refs) with ordinality v(url,pos)
 left join midan_dispatch.regional_video_import_v1 t on t.source_key=c.source_key and t.position=v.pos
 where r.enabled and (c.source_id in ('nahermedia','alkhabour','euphrats-post','d24net','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) and c.kind='video' and not exists(select 1 from midan_dispatch.regional_video_exclusions_v2 e where e.source_key=c.source_key) and not exists(select 1 from midan_dispatch.regional_ref_refresh_v3 z where z.source_key=c.source_key and z.state='fetching' and z.next_at>now()) and not exists(select 1 from midan_dispatch.regional_storage_recovery_clock_v2 k where k.source_key=c.source_key and k.position=v.pos and t.status in ('storage_error','fetching') and k.recovered_at is null and k.deadline_at<=now()) and c.expires_at>now()
 and NOT (c.source_id='alekhbariahsy' AND c.published_at>=timestamptz '2026-12-06 05:07:43+00') and c.published_at between least(now()-interval '6 hours',case when now() < timestamptz '2026-12-14 00:00:00+03' then timestamptz '2026-12-13 07:00:00+03' else now()-interval '6 hours' end) and now()+interval '1 minute'
 and (t.source_key is null or (t.status='ready' and t.expires_at<=now() and exists(select 1 from midan_facebook.regional_video_jobs_v1 j join midan_facebook.outbox o on o.message_id=j.delivery_id where j.source_key=c.source_key and j.position=t.position and o.state='pending' and o.provider_id is null and o.external_url is null)) or (t.status<>'ready' and t.retry_at<=now() and t.attempts<5))) and not exists(select 1 from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id) left join midan_dispatch.regional_video_recovery_v1 a using(source_key) where r.enabled and (c.source_id in ('nahermedia','d24net','euphrats-post','alkhabour','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) and c.kind='video' and not exists(select 1 from midan_dispatch.regional_video_exclusions_v2 e where e.source_key=c.source_key) and (c.media_refs='[]'::jsonb or exists(select 1 from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=c.source_key and jsonb_array_length(c.media_refs)<e.expected_count)) and c.expires_at>now() and c.published_at>=greatest(timestamptz '2026-12-13 07:00:00+03',now()-interval '24 hours') and (a.source_key is null or (a.state in ('retry','fetching') and a.next_at<=now()))) and not exists(select 1 from midan_dispatch.regional_ref_refresh_candidates_v3() x left join midan_dispatch.regional_ref_refresh_v3 z using(source_key) where z.source_key is null or (z.attempts<2 and z.next_at<=now())) then return null; end if;
 if exists(select 1 from midan_dispatch.regional_video_import_v1 where status='fetching' and retry_at>now()) or (select coalesce(sum(bytes),0) from midan_dispatch.regional_video_import_v1 where expires_at>now())>83886080 then return null; end if;
 select net.http_post(url:='https://midan-regional-video-import.midan-khabar.workers.dev/import',headers:=jsonb_build_object('authorization','Bearer '||decrypted_secret),body:='{}'::jsonb,timeout_milliseconds:=45000) into n from vault.decrypted_secrets where name='midan_regional_import_trigger_v1'; return n;
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_facebook.reserve_video_delivery_v1(text,integer,text)'::regprocedure)) is distinct from '1e6ef922ed4397eb5b56f457e929fb8c' then raise exception 'concurrent change reserve_video_delivery_v1';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_facebook.reserve_video_delivery_v1(p_source text, p_position integer, p_hash text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r midan_facebook.video_delivery_registry_v1%rowtype; inserted integer;
begin
 if p_source is null or p_source !~ '^(private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$' or p_position is null or p_position not between 1 and 30 or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return 'rejected'; end if;
 insert into midan_facebook.video_delivery_registry_v1(source_key,position,original_sha256) values(p_source,p_position,p_hash) on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=1 then return 'reserved'; end if;
 select * into r from midan_facebook.video_delivery_registry_v1 where source_key=p_source and position=p_position;
 if found then
  if r.original_sha256<>p_hash then return 'source_changed'; end if;
  return 'existing_'||r.state;
 end if;
 return 'duplicate_public';
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_facebook.reserve_video_delivery_v2(text,integer,text,bigint,text,text[])'::regprocedure)) is distinct from '99eaef911721a6aa6ce3e0ad2addc1e2' then raise exception 'concurrent change reserve_video_delivery_v2';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_facebook.reserve_video_delivery_v2(p_source text, p_position integer, p_hash text, p_duration bigint, p_version text, p_frames text[])
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r midan_facebook.video_delivery_registry_v1%rowtype; frames bit(64)[]; outcome text; is_private boolean;
begin
 if p_source is null or p_source !~ '^(private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$' or p_position is null or p_position not between 1 and 30 or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_duration is null or p_duration not between 1 and 86400000 or p_version is distinct from 'central-dhash7-v1' then return 'rejected'; end if;
 if p_frames is not null then
  if p_duration<2000 or array_ndims(p_frames)<>1 or array_lower(p_frames,1)<>1 or cardinality(p_frames)<>7 or exists(select 1 from unnest(p_frames) x where x is null or x !~ '^[01]{64}$') then return 'rejected'; end if;
  if (select count(distinct x) from unnest(p_frames) x)<4 then return 'rejected'; end if;
  select array_agg(x::bit(64) order by i) into frames from unnest(p_frames) with ordinality t(x,i);
 end if;
 is_private:=p_source ~ '^private-source99:';
 perform pg_advisory_xact_lock(1343527822,771);
 select * into r from midan_facebook.video_delivery_registry_v1 where source_key=p_source and position=p_position;
 if found then
  if r.original_sha256<>p_hash then return 'source_changed'; end if;
  return 'existing_'||r.state;
 end if;
 if not is_private and frames is not null and exists(
  select 1 from midan_facebook.video_delivery_registry_v1 v
  cross join lateral (select count(*) filter(where d<=5) close_frames,sum(d) total_distance from (select bit_count(v.visual_frames[i] # frames[i]) d from generate_series(1,7) i) s) m
  where not v.private_source and v.fingerprint_version=p_version and cardinality(v.visual_frames)=7
  and v.duration_ms between p_duration*0.97-350 and p_duration*1.03+350
  and abs(v.duration_ms-p_duration)<=greatest(350,least(v.duration_ms,p_duration)*.02)
  and m.close_frames>=6 and m.total_distance<=28
 ) then return 'duplicate_visual'; end if;
 outcome:=midan_facebook.reserve_video_delivery_v1(p_source,p_position,p_hash);
 if outcome='reserved' then update midan_facebook.video_delivery_registry_v1 set duration_ms=p_duration,visual_frames=frames,fingerprint_version=p_version where source_key=p_source and position=p_position; end if;
 return outcome;
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_facebook.regional_video_items_v1()'::regprocedure)) is distinct from '1ff9b5446e15c90af2fd3fbd4b3520dd' then raise exception 'concurrent change regional_video_items_v1';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_facebook.regional_video_items_v1()
 RETURNS TABLE(message_id bigint, job jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select v.delivery_id,jsonb_build_object('messageId',v.delivery_id::text,'confirmed',true,'kind','news','priority','normal',
 'text',case when c.source_id='isfmoisy' and nullif(trim(c.observed_text),'') is null then r.label else trim(regexp_replace(regexp_replace(regexp_replace(replace(replace(replace(midan_dispatch.clean_alkhabour_footer_v1(c.source_id,c.observed_text),'&quot;','"'),'&amp;','&'),'&rlm;',''),'(https?://[^[:space:]]+)','','g'),'#(فرات_بوست|د24|ديرالزور_24|دير_الزور_24|شبكة_الخابور|نهر_ميديا|صهيب_اليعربي)([[:space:]:：]|$)',' ','g'),'(^|\n)[[:blank:]]*(رابط اليوتيوب|المصدر الأصلي|المصدر)[[:blank:]]*:[^\n]*',' ','g'))
 end ||case when jsonb_array_length(c.media_refs)>1 then E'\n\n' || 'المقطع '||v.position||' من '||jsonb_array_length(c.media_refs) else '' end
,
 'hashtags','[]'::jsonb,'hasVideo',true,'mediaKind','video','imageExpected',false,'mediaRightsVerified',true,'expectedCount',0,'images','[]'::jsonb,
 'regionalVideo',true,'sourceKey',v.source_key,'videoPosition',v.position,'videoSourceRevision',v.revision,'sourceSha256',v.sha256)
 from midan_facebook.regional_video_jobs_v1 v join midan_dispatch.regional_content_v1 c using(source_key)
 join midan_dispatch.regional_source_registry_v1 r using(source_id) join midan_dispatch.facebook_video_source_permissions_v1 p using(source_id)
 join midan_dispatch.regional_video_import_v1 i on i.source_key=v.source_key and i.position=v.position and i.sha256=v.sha256
 where session_user in ('postgres','midan_dispatch_sender_login_v1') and not midan_facebook.regional_video_requires_group_v1(v.delivery_id) and r.enabled and p.enabled and c.kind='video' and c.expires_at>now()
 and i.status='ready' and i.expires_at>now() and i.bytes between 64 and 67108864
 and i.ref_hash=encode(sha256(convert_to(c.media_refs->>(i.position-1),'UTF8')),'hex')
 and v.revision=encode(sha256(convert_to(c.evidence_sha256||':'||i.sha256||':'||i.position,'UTF8')),'hex')
 and ((c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation')) OR (c.source_id<>'isfmoisy'  and midan_facebook.editorial_allowed_v2(jsonb_build_object('title',split_part(c.observed_text,chr(10),1),'fullText',c.observed_text))
 and midan_dispatch.public_editorial_reason_v2(c.source_id,null,c.observed_text) is null
 and not midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
 ))
 and not midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 and not midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
$function$
;
do $g$ begin if md5(pg_get_functiondef('midan_facebook.enqueue_regional_video_v1()'::regprocedure)) is distinct from '36724dab0b07555fc5c3b1374bb11ec8' then raise exception 'concurrent change enqueue_regional_video_v1';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_facebook.enqueue_regional_video_v1()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
 if session_user not in ('postgres','midan_dispatch_sender_login_v1') then raise insufficient_privilege; end if;
 insert into midan_facebook.regional_video_jobs_v1(source_key,position,sha256,revision)
 select c.source_key,i.position,i.sha256,encode(sha256(convert_to(c.evidence_sha256||':'||i.sha256||':'||i.position,'UTF8')),'hex')
 from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id)
 join midan_dispatch.facebook_video_source_permissions_v1 p using(source_id)
 join midan_dispatch.regional_video_import_v1 i using(source_key)
 where r.enabled and p.enabled and c.kind='video' and c.expires_at>now() and i.status='ready' and i.expires_at>now() and i.bytes between 64 and 67108864
 and i.ref_hash=encode(sha256(convert_to(c.media_refs->>(i.position-1),'UTF8')),'hex')
 and c.published_at between greatest(timestamptz '2026-12-13 07:00:00+03',now()-interval '24 hours') and now()+interval '1 minute'
 and ((c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation')) OR (c.source_id<>'isfmoisy'  and length(c.observed_text) between 10 and 30000
 and not midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
 ))
 and not midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 and not midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
 order by c.published_at,c.source_key,i.position
 on conflict do nothing;
 get diagnostics n=row_count;
 return n;
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_facebook.bound_video_preparation_v5()'::regprocedure)) is distinct from '5ecfc4eae5d1230f9f33e8a4aa2aec9d' then raise exception 'concurrent change bound_video_preparation_v5';end if;end$g$;
CREATE OR REPLACE FUNCTION midan_facebook.bound_video_preparation_v5()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE k text;n integer;
BEGIN
 IF session_user NOT IN ('postgres','midan_dispatch_sender_login_v1') THEN RETURN NEW;END IF;
 IF NEW.job->>'hasVideo' IS DISTINCT FROM 'true' THEN RETURN NEW;END IF;
 k:=NEW.job->>'sourceKey';
 IF k IS NULL OR length(k)>180 OR k !~ '^(private-source99|isfmoisy|nahermedia|alkhabour|euphrats-post|d24net|voice:suhebb0):[0-9]+$' THEN RETURN NEW;END IF;
 -- Never infer a negative publication receipt from a media-preparation failure.
 IF NEW.provider_id IS NOT NULL OR NEW.external_url IS NOT NULL OR OLD.provider_id IS NOT NULL OR OLD.external_url IS NOT NULL
 OR OLD.job ? 'videoRegistry' OR NEW.job ? 'videoRegistry' OR OLD.job ? 'videoQuotaReceipt' OR NEW.job ? 'videoQuotaReceipt'
 OR OLD.state IN ('sending','submitted','published','unknown')
 OR EXISTS(SELECT 1 FROM midan_facebook.video_delivery_registry_v1 v WHERE v.source_key=k) THEN RETURN NEW;END IF;
 IF NEW.state IN ('pending','preparing') AND EXISTS(SELECT 1 FROM midan_facebook.video_preparation_terminal_v5 t WHERE t.message_id=NEW.message_id AND t.source_key=k) THEN
  NEW.state:='hold';NEW.diagnostic:='video_preparation_five_failures';NEW.lease_until:=NULL;RETURN NEW;
 END IF;
 IF OLD.state<>'preparing' OR NEW.state NOT IN ('pending','hold') OR NEW.attempt IS NULL OR OLD.attempt IS DISTINCT FROM NEW.attempt OR NOT midan_facebook.video_preparation_is_failure_v5(NEW.diagnostic) THEN RETURN NEW;END IF;
 INSERT INTO midan_facebook.video_preparation_failures_v5(message_id,attempt,source_key,reason) VALUES(NEW.message_id,NEW.attempt,k,NEW.diagnostic) ON CONFLICT DO NOTHING;
 SELECT count(*) INTO n FROM midan_facebook.video_preparation_failures_v5 f WHERE f.message_id=NEW.message_id AND f.source_key=k;
 IF n>=5 THEN
  INSERT INTO midan_facebook.video_preparation_terminal_v5(message_id,source_key,reason,failures) VALUES(NEW.message_id,k,NEW.diagnostic,n) ON CONFLICT DO NOTHING;
  NEW.state:='hold';NEW.diagnostic:='video_preparation_five_failures';NEW.lease_until:=NULL;
 END IF;
 RETURN NEW;
END $function$
;
