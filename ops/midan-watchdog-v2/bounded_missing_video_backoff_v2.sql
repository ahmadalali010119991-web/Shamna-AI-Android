set local lock_timeout='3s';
do $guard$ begin
if (select md5(prosrc) from pg_proc where pronamespace='midan_dispatch'::regnamespace and proname='claim_missing_regional_video_v1') is distinct from '60c070fa84f7b965728b00e19a970915' then raise exception 'migration needs latest function';end if;
if (select md5(prosrc) from pg_proc where pronamespace='midan_dispatch'::regnamespace and proname='finish_missing_regional_video_v1') is distinct from '19da746854d052ab6ca7e2d023cf79fd' then raise exception 'migration needs latest function';end if;
end $guard$;
alter table midan_dispatch.regional_video_recovery_v1 drop constraint regional_video_recovery_v1_attempts_check, add constraint regional_video_recovery_v1_attempts_check check(attempts between 0 and 5);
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
 where r.enabled and c.source_id in ('nahermedia','d24net','euphrats-post','alkhabour','suhebb0') and c.kind='video' and (c.media_refs='[]'::jsonb or exists(select 1 from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=c.source_key and jsonb_array_length(c.media_refs)<e.expected_count)) and c.expires_at>now()
 and c.published_at>=greatest(timestamptz '2026-12-13 07:00:00+03',now()-interval '24 hours')
 and (a.source_key is null or (a.state in ('retry','fetching') and a.attempts<5 and a.next_at<=now()))
 order by coalesce(a.attempts,0),c.published_at limit 1;
 if not found then return null;end if;
 insert into midan_dispatch.regional_video_recovery_v1 as a(source_key,attempts,state,lease,next_at) values(x.source_key,1,'fetching',tok,now()+interval '2 minutes')
 on conflict(source_key) do update set attempts=a.attempts+1,state='fetching',lease=tok,next_at=now()+interval '2 minutes',updated_at=now();
 return jsonb_build_object('sourceKey',x.source_key,'channel',x.channel,'mid',regexp_replace(x.source_key,'^.*:',''),'publishedAt',x.published_at,'lease',tok,'expectedCount',x.expected_count);
end $function$
;
CREATE OR REPLACE FUNCTION midan_dispatch.finish_missing_regional_video_v1(p_lease uuid, p_refs jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x midan_dispatch.regional_video_recovery_v1%rowtype; n integer; result text;begin
 if session_user not in ('postgres','midan_dispatch_sender_login_v1') then raise insufficient_privilege;end if;
 select * into x from midan_dispatch.regional_video_recovery_v1 where lease=p_lease and state='fetching' for update;
 if not found then return 'stale';end if;
 if jsonb_typeof(p_refs) is distinct from 'array' or jsonb_array_length(p_refs)>30 or exists(select 1 from jsonb_array_elements_text(p_refs) u where length(u)>2048 or u !~* '^https://([a-z0-9-]+[.])*(telegram-cdn[.]org|telesco[.]pe|telegram[.]org|cdn-telegram[.]org)(/|$)') then raise invalid_parameter_value;end if;
 if jsonb_array_length(p_refs)>=coalesce((select e.expected_count from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=x.source_key),1) and (select count(distinct u) from jsonb_array_elements_text(p_refs) u)=jsonb_array_length(p_refs) then
 update midan_dispatch.regional_content_v1 c set media_refs=p_refs,evidence_sha256=encode(sha256(convert_to(jsonb_build_object('body',c.observed_text,'kind',c.kind,'media',p_refs,'links',c.links)::text,'UTF8')),'hex'),observed_at=now()
 where c.source_key=x.source_key and c.kind='video' and jsonb_array_length(c.media_refs)<jsonb_array_length(p_refs) and c.expires_at>now();
 end if;
 result:=case when exists(select 1 from midan_dispatch.regional_content_v1 c where c.source_key=x.source_key and jsonb_array_length(c.media_refs)>=coalesce((select e.expected_count from midan_facebook.regional_video_group_expectations_v1 e where e.source_key=c.source_key),1)) then 'recovered' when x.attempts>=5 then 'skipped' else 'retry' end;
 update midan_dispatch.regional_video_recovery_v1 set state=result,next_at=now()+make_interval(mins=>case x.attempts when 1 then 3 when 2 then 6 when 3 then 15 else 45 end),updated_at=now(),lease=null where source_key=x.source_key;
 return result;
end $function$
;