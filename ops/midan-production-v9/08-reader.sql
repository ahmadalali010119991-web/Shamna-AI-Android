set local lock_timeout='2s';
create table midan_dispatch.reader_proof_v10(job_id uuid primary key references midan_dispatch.regional_reader_jobs_v2, proof jsonb not null, saved_at timestamptz not null default now());
create table midan_dispatch.reader_retry_v10(source_key text primary key,attempts int not null default 0,next_at timestamptz not null default now(),last_code text);
create table midan_dispatch.reader_pin_schedule_v10(channel text primary key,next_at timestamptz not null);
revoke all on midan_dispatch.reader_proof_v10,midan_dispatch.reader_pin_schedule_v10,midan_dispatch.reader_retry_v10 from public,anon,authenticated;
create function midan_dispatch.reader_verified_v10(k text,sha text,n bigint,ref text,input_evidence text) returns boolean language sql stable set search_path='' as $f$
 select exists(select from midan_dispatch.regional_reader_jobs_v2 j join midan_dispatch.reader_proof_v10 z using(job_id)
 join midan_dispatch.regional_reader_source_pins_v2 p using(source_id,peer_id,channel)
 join midan_dispatch.regional_source_registry_v1 r using(source_id)
 where j.source_key=k and j.state='staged' and j.source_evidence_sha256=input_evidence and lower(r.channel)=j.channel and r.enabled
 and ref=encode(sha256(convert_to('reader-v10:'||j.job_id::text||':'||input_evidence,'UTF8')),'hex')
 and z.proof->>'sha256'=sha and z.proof->>'bytes'=n::text and z.proof->>'sourceKey'=k)
$f$;
revoke all on function midan_dispatch.reader_verified_v10(text,text,bigint,text,text) from public,anon,authenticated;
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.regional_reader_candidates_v2(timestamp with time zone)'::regprocedure)) is distinct from 'ef2390fb46de30be625ff4d328c742e6' then raise exception 'concurrent regional_reader_candidates_v2';end if;end$g$;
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
 AND c.kind='video' AND c.expires_at>now() AND (c.published_at>=greatest(p_since,now()-interval '6 hours') or (c.source_key='isfmoisy:3137' and c.published_at>=now()-interval '6 hours')) AND c.published_at<=now()+interval '1 minute'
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
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.claim_missing_regional_video_v1()'::regprocedure)) is distinct from '2eddd92abcfabd3af514fae7c6e7b8bb' then raise exception 'concurrent claim_missing_regional_video_v1';end if;end$g$;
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
 where not exists(select from midan_dispatch.regional_reader_jobs_v2 rr where rr.source_key=c.source_key and (rr.state='staged' or rr.state='leased' and rr.lease_expires_at>now())) and r.enabled and (c.source_id in ('nahermedia','d24net','euphrats-post','alkhabour','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) and c.kind='video' and not exists(select 1 from midan_dispatch.regional_video_exclusions_v2 e where e.source_key=c.source_key) and (c.media_refs='[]'::jsonb or exists(select 1 from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=c.source_key and jsonb_array_length(c.media_refs)<e.expected_count)) and c.expires_at>now()
 and c.published_at>=greatest(timestamptz '2026-12-13 07:00:00+03',now()-interval '24 hours')
 and (a.source_key is null or (a.state in ('retry','fetching') and a.attempts<5 and a.next_at<=now()))
 order by coalesce(a.attempts,0),c.published_at limit 1;
 if not found then return null;end if;
 insert into midan_dispatch.regional_video_recovery_v1 as a(source_key,attempts,state,lease,next_at) values(x.source_key,1,'fetching',tok,now()+interval '2 minutes')
 on conflict(source_key) do update set attempts=a.attempts+1,state='fetching',lease=tok,next_at=now()+interval '2 minutes',updated_at=now();
 return jsonb_build_object('sourceKey',x.source_key,'channel',x.channel,'mid',regexp_replace(x.source_key,'^.*:',''),'publishedAt',x.published_at,'lease',tok,'expectedCount',x.expected_count);
end $function$
;
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.claim_regional_video_import_v1()'::regprocedure)) is distinct from 'b6b2994f4fb974e270eef39d6bcc242f' then raise exception 'concurrent claim_regional_video_import_v1';end if;end$g$;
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
 where not exists(select from midan_dispatch.regional_reader_jobs_v2 rr where rr.source_key=c.source_key and (rr.state='staged' or rr.state='leased' and rr.lease_expires_at>now())) and r.enabled and (c.source_id in ('nahermedia','alkhabour','euphrats-post','d24net','suhebb0') OR (c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation'))) and c.kind='video' and not exists(select 1 from midan_dispatch.regional_video_exclusions_v2 e where e.source_key=c.source_key) and not exists(select 1 from midan_dispatch.regional_ref_refresh_v3 z where z.source_key=c.source_key and z.state='fetching' and z.next_at>now()) and not exists(select 1 from midan_dispatch.regional_storage_recovery_clock_v2 k where k.source_key=c.source_key and k.position=v.ord and t.status in ('storage_error','fetching') and k.recovered_at is null and k.deadline_at<=now()) and c.expires_at>now()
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
do $g$ begin if md5(pg_get_functiondef('midan_facebook.enqueue_regional_video_v1()'::regprocedure)) is distinct from 'e5f8ea07c924631b668411d85f6b75e5' then raise exception 'concurrent enqueue_regional_video_v1';end if;end$g$;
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
 and ((i.ref_hash=encode(sha256(convert_to(c.media_refs->>(i.position-1),'UTF8')),'hex')) or (i.position=1 and midan_dispatch.reader_verified_v10(c.source_key,i.sha256,i.bytes,i.ref_hash,c.evidence_sha256)))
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
do $g$ begin if md5(pg_get_functiondef('midan_facebook.regional_video_items_v1()'::regprocedure)) is distinct from '6994e029b8e4a4355161a997970d31b0' then raise exception 'concurrent regional_video_items_v1';end if;end$g$;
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
 and ((i.ref_hash=encode(sha256(convert_to(c.media_refs->>(i.position-1),'UTF8')),'hex')) or (i.position=1 and midan_dispatch.reader_verified_v10(c.source_key,i.sha256,i.bytes,i.ref_hash,c.evidence_sha256)))
 and v.revision=encode(sha256(convert_to(c.evidence_sha256||':'||i.sha256||':'||i.position,'UTF8')),'hex')
 and ((c.source_id='isfmoisy' and r.channel='ISFMOISY' and c.source_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' and c.published_at>=r.updated_at and exists(select from midan_dispatch.facebook_video_source_permissions_v1 ip where ip.source_id='isfmoisy' and ip.enabled and ip.attested_at<=now() and ip.basis='owner_attestation')) OR (c.source_id<>'isfmoisy'  and midan_facebook.editorial_allowed_v2(jsonb_build_object('title',split_part(c.observed_text,chr(10),1),'fullText',c.observed_text))
 and midan_dispatch.public_editorial_reason_v2(c.source_id,null,c.observed_text) is null
 and not midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
 ))
 and not midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 and not midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
$function$
;

create function midan_dispatch.reader_v10(op text,b jsonb) returns jsonb language plpgsql security definer set search_path='' as $f$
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
 if j.source_key='isfmoisy:3137' then m:=jsonb_set(m,'{activatedAt}',to_jsonb((m->>'publishedAt')::bigint*1000));end if;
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
