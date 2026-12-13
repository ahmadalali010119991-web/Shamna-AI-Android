set local lock_timeout='3s';
do $check$ begin
if (select md5(prosrc) from pg_proc where proname='enqueue_regional_video_v1' and pronamespace in ('midan_facebook'::regnamespace,'midan_dispatch'::regnamespace)) is distinct from '50b4dae6f32999b032df26f34ea26fcf' then raise exception 'changed function';end if;
if (select md5(prosrc) from pg_proc where proname='finish_regional_video_import_v1' and pronamespace in ('midan_facebook'::regnamespace,'midan_dispatch'::regnamespace)) is distinct from 'e309281ae22ddd0d264358b193915278' then raise exception 'changed function';end if;
if (select md5(prosrc) from pg_proc where proname='regional_video_items_v1' and pronamespace in ('midan_facebook'::regnamespace,'midan_dispatch'::regnamespace)) is distinct from '40a17c3859ee55ab26acf783455f3b83' then raise exception 'changed function';end if;
end $check$;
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
 and length(c.observed_text) between 10 and 30000
 and not midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
 and not midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 and not midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
 order by c.published_at,c.source_key,i.position
 on conflict do nothing;
 get diagnostics n=row_count;
 return n;
end $function$
;
CREATE OR REPLACE FUNCTION midan_dispatch.finish_regional_video_import_v1(p_lease uuid, p_status text, p_hash text, p_bytes integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if p_status not in ('ready','http_404','http_429','http_error','invalid_file','over_limit','storage_error','unavailable') or p_status is null then return false; end if;
 if p_status='ready' and (p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_bytes is null or p_bytes not between 64 and 67108864) then return false; end if;
 update midan_dispatch.regional_video_import_v1 t set status=p_status,updated_at=now(),retry_at=now()+interval '15 minutes',
 sha256=case when p_status='ready' then p_hash end, bytes=case when p_status='ready' then p_bytes end,
 expires_at=case when p_status='ready' then now()+interval '6 hours' end
 where lease=p_lease and status='fetching' and exists(select 1 from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id) where r.enabled and c.source_key=t.source_key and c.kind='video' and t.ref_hash=encode(sha256(convert_to(c.media_refs->>(t.position-1),'UTF8')),'hex'));
 return found;
end $function$
;
CREATE OR REPLACE FUNCTION midan_facebook.regional_video_items_v1()
 RETURNS TABLE(message_id bigint, job jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select v.delivery_id,jsonb_build_object('messageId',v.delivery_id::text,'confirmed',true,'kind','news','priority','normal',
 'text',left(trim(regexp_replace(regexp_replace(regexp_replace(replace(replace(replace(midan_dispatch.clean_alkhabour_footer_v1(c.source_id,c.observed_text),'&quot;','"'),'&amp;','&'),'&rlm;',''),'(https?://[^[:space:]]+)','','g'),'#(فرات_بوست|د24|ديرالزور_24|دير_الزور_24|شبكة_الخابور|نهر_ميديا|صهيب_اليعربي)([[:space:]:：]|$)',' ','g'),'(^|\n)[[:blank:]]*(رابط اليوتيوب|المصدر الأصلي|المصدر)[[:blank:]]*:[^\n]*',' ','g')),4500)
 ||case when jsonb_array_length(c.media_refs)>1 then E'\n\n' || 'المقطع '||v.position||' من '||jsonb_array_length(c.media_refs) else '' end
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
 and not midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
 and not midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 and not midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
$function$
;