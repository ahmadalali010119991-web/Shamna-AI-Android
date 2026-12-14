set local lock_timeout='2s';
do $guard$ begin if (select pg_get_constraintdef(oid) from pg_constraint where conname='intake_candidates_source_id_check' and conrelid='midan_dispatch.intake_candidates'::regclass) is distinct from $old$CHECK ((source_id = ANY (ARRAY['sana'::text, 'aljazeera'::text, 'suhebb0'::text, 'enabbaladi'::text, 'anadolu'::text, 'bbc-ar'::text, 'dw-ar'::text, 'france24-ar'::text, 'un-ar'::text, 'bbc-world-more'::text, 'bbc-europe-more'::text, 'npr-world'::text, 'aljazeera-world-en'::text, 'nos-netherlands'::text, 'hurriyet-turkey'::text, 'cumhuriyet-turkey'::text, 'guardian-refugees'::text, 'guardian-migration'::text, 'tagesschau-germany'::text, 'nahermedia'::text, 'd24net'::text, 'euphrats-post'::text, 'alkhabour'::text, 'alekhbariahsy'::text, 'anadolu-telegram'::text])))$old$ then raise exception 'source list changed';end if;end $guard$;
alter table midan_dispatch.intake_candidates drop constraint intake_candidates_source_id_check,add constraint intake_candidates_source_id_check CHECK ((source_id = ANY (ARRAY['sana'::text, 'aljazeera'::text, 'suhebb0'::text, 'enabbaladi'::text, 'anadolu'::text, 'bbc-ar'::text, 'dw-ar'::text, 'france24-ar'::text, 'un-ar'::text, 'bbc-world-more'::text, 'bbc-europe-more'::text, 'npr-world'::text, 'aljazeera-world-en'::text, 'nos-netherlands'::text, 'hurriyet-turkey'::text, 'cumhuriyet-turkey'::text, 'guardian-refugees'::text, 'guardian-migration'::text, 'tagesschau-germany'::text, 'nahermedia'::text, 'd24net'::text, 'euphrats-post'::text, 'alkhabour'::text, 'alekhbariahsy'::text, 'anadolu-telegram'::text,'isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov'])));
insert into midan_dispatch.regional_source_registry_v1(source_id,label,channel,enabled,publication_mode,evidence,updated_at) values
('isfmoisy','قوى الأمن الداخلي','ISFMOISY',true,'original_summary','https://t.me/ISFMOISY • public news • no video license inferred',clock_timestamp()),
('sypresidency','رئاسة الجمهورية العربية السورية','SyPresidency',true,'original_summary','https://t.me/SyPresidency • critical official notices only • no video license inferred',clock_timestamp()),
('syrianmoi','وزارة الداخلية السورية','syrianmoi',true,'original_summary','https://t.me/syrianmoi • critical official notices only • no video license inferred',clock_timestamp()),
('syrianmofaex1','وزارة الخارجية والمغتربين السورية','syrianmofaex1',true,'original_summary','https://t.me/syrianmofaex1 • critical official notices only • no video license inferred',clock_timestamp()),
('syrmoff','وزارة المالية السورية','SyrMOfF',true,'original_summary','https://t.me/SyrMOfF • critical official notices only • no video license inferred',clock_timestamp()),
('symofe','وزارة الأوقاف السورية','SyMOfE',true,'original_summary','https://t.me/SyMOfE • critical official notices only • no video license inferred',clock_timestamp()),
('syrmofh','وزارة الصحة السورية','SyrMOfh',true,'original_summary','https://t.me/SyrMOfh • critical official notices only • no video license inferred',clock_timestamp()),
('syrmoegov','وزارة التربية والتعليم السورية','SyrMOEgov',true,'original_summary','https://t.me/SyrMOEgov • critical official notices only • no video license inferred',clock_timestamp());
create function midan_dispatch.gov_admit_v9(src text,body text,kind text) returns boolean language plpgsql immutable set search_path='' as $b$
declare s text:=btrim(regexp_replace(translate(regexp_replace(lower(coalesce(body,'')),'[ـًٌٍَُِّْٰ]','','g'),'أإآٱىةؤئ','اااايهوي'),'[^ء-يa-z0-9٠-٩]+',' ','g'));
begin
 if src='isfmoisy' then return kind in ('text','photo','video'); end if;
 if src not in ('isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov') or kind not in ('text','photo') or length(s)<32 then return false;end if;
 if left(s,170) ~ '(تهني|يهن|تعزيه|يعزي|ورشه|تكريم|معرض |احتفال|مسابقه|مهرجان|بطوله |جوله تفقديه|زياره ميدانيه|لقطات|جانب من|جلسه تدريبيه|تدريب الكوادر|اعلان (مناقصه|مزايده|توظيف)|حفل |استقبل |التقي |بحث مع |اجتماع دوري)' then return false;end if;
 if left(s,180) !~ '(^| )(بيان|تصريح|تعميم|مرسوم|قرار|عاجل|تحذير|تنويه عاجل|اعلان طاري|اصدر|اصدرت|تعلن|يعلن|قررت|يقرر|نعلن|تدين|تحذر|تنفي|نفي|المتحدث الرسمي|الناطق الرسمي)( |$)' then return false;end if;
 return left(s,750) ~ '(مرسوم (رياسي|تشريعي|رقم)|عفو عام|حاله الطواري|حظر (التجول|التجوال)|اغلاق (الحدود|المعابر|المجال الجوي|المطارات)|فتح (المعابر|الحدود|المجال الجوي)|وقف اطلاق النار|وقف العمليات|اتفاقي?ه? (سلام|امني|دفاع)|اعتداء|عدوان|قصف|تفجير|انفجار|هجوم|انتهاك السياده|رفع العقوبات|اجلاء|اخلاء|كارثه|زلزال|سيول|فيضانات|تفشي|وباء|تعليق (الدوام|الدراسه|الرحلات)|تعطيل (الدوام|الجهات)|تاجيل (الامتحانات|امتحانات)|نتائج (امتحانات|الشهاده|الثانويه)|زياده (الرواتب|الاجور|المعاشات)|رفع (الرواتب|الحد الادني)|صرف (الرواتب|المعاشات)|اعفاء ضريبي|الغاء الضرائب|ضريبه الدخل|الموازنه العامه|بدايه شهر رمضان|اول ايام (شهر رمضان|عيد)|موعد (عيد الفطر|عيد الاضحي)|تعليق الحج|اغلاق المساجد|استقاله الحكومه|تشكيل الحكومه|تعديل وزاري|انتخابات|اعلان دستوري)';
end $b$;
revoke all on function midan_dispatch.gov_admit_v9(text,text,text) from public,anon,authenticated;
do $g$ begin if (select md5(prosrc) from pg_proc where proname='capture_regional_content_v1' and pronamespace='midan_dispatch'::regnamespace) is distinct from 'c039ba3fb4624f244753464ac4ea2477' then raise exception 'concurrent capture_regional_content_v1';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_dispatch.capture_regional_content_v1(p_source text, p_status integer, p_state text, p_observed integer, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE c midan_dispatch.regional_source_registry_v1%ROWTYPE; x record; safe_rows jsonb:='[]'; n integer:=0; captured integer:=0; rejected integer:=0; k text; h text; t timestamptz:=clock_timestamp(); st text;
BEGIN
 IF session_user NOT IN ('midan_dispatch_relay_v1','postgres') THEN RAISE insufficient_privilege; END IF;
 SELECT * INTO c FROM midan_dispatch.regional_source_registry_v1 WHERE source_id=p_source AND enabled;
 IF NOT FOUND THEN RETURN jsonb_build_object('inserted',0,'contentSaved',0,'excluded',0); END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows)>30 OR octet_length(p_rows::text)>700000 THEN RAISE invalid_parameter_value; END IF;
 FOR x IN SELECT * FROM jsonb_to_recordset(p_rows) r(mid text,at timestamptz,kind text,body text,media jsonb,links jsonb) LOOP
  IF x.mid IS NULL OR x.mid !~ '^[1-9][0-9]{0,11}$' OR x.at IS NULL OR x.at NOT BETWEEN t-interval '6 hours' AND t+interval '1 minute' OR x.kind IS NULL OR x.kind NOT IN ('text','photo','video','unsupported') OR x.body IS NULL OR length(x.body)>30000 OR jsonb_typeof(x.media) IS DISTINCT FROM 'array' OR jsonb_array_length(x.media)>30 OR jsonb_typeof(x.links) IS DISTINCT FROM 'array' OR jsonb_array_length(x.links)>30 THEN RAISE invalid_parameter_value;END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(x.media) u WHERE length(u)>2048 OR u !~* '^https://([a-z0-9-]+\.)*(telegram-cdn\.org|telesco\.pe|telegram\.org|cdn-telegram\.org)(/|$)') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(x.links) u WHERE length(u)>2048 OR u !~* '^https://') THEN RAISE invalid_parameter_value;END IF;
  IF p_source in ('isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov') and (x.at<c.updated_at or not midan_dispatch.gov_admit_v9(p_source,x.body,x.kind)) THEN rejected:=rejected+1;CONTINUE; END IF;
  IF p_source='suhebb0' AND x.kind<>'video' THEN CONTINUE; END IF; IF p_source='alekhbariahsy' AND x.kind='video' AND x.at>=timestamptz '2026-12-06 05:07:43+00' THEN
   rejected:=rejected+1;
   CONTINUE;
  END IF;
  k:=(case when p_source='suhebb0' then 'voice:suhebb0' else p_source end)||':'||x.mid;
  IF midan_dispatch.excluded_source_v1(p_source,k,'https://t.me/'||c.channel||'/'||x.mid,c.label,concat_ws(E'\n',x.body,x.links::text)) THEN
   rejected:=rejected+1;
   PERFORM 1 FROM midan_dispatch.authority WHERE id FOR UPDATE;
   DELETE FROM midan_dispatch.regional_content_v1 WHERE source_key=k;
   UPDATE midan_dispatch.intake_candidates SET preparation_after='infinity'::timestamptz,preparation_lease=NULL WHERE source_key=k;
   UPDATE midan_dispatch.prepared_delivery p SET revoked_at=clock_timestamp() FROM midan_dispatch.jobs j WHERE p.source_key=k AND j.source_key=k AND j.state IN ('queued','claimed') AND p.revoked_at IS NULL;
   UPDATE midan_dispatch.jobs SET state='blocked',deadline=NULL WHERE source_key=k AND state IN ('queued','claimed');
   CONTINUE;
  END IF;
  safe_rows:=safe_rows||jsonb_build_array(jsonb_build_object('mid',x.mid,'at',x.at,'kind',x.kind));
 END LOOP;
 n:=midan_dispatch.capture_regional_source_v1(p_source,p_status,p_state,p_observed,safe_rows);
 IF p_state='observed' AND p_status=200 THEN
  FOR x IN SELECT * FROM jsonb_to_recordset(p_rows) r(mid text,at timestamptz,kind text,body text,media jsonb,links jsonb) LOOP
   k:=(case when p_source='suhebb0' then 'voice:suhebb0' else p_source end)||':'||x.mid;
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(safe_rows) a WHERE a->>'mid'=x.mid) OR NOT EXISTS(SELECT 1 FROM midan_dispatch.intake_candidates i WHERE i.source_key=k AND i.published_at=x.at AND i.source_id=p_source) THEN CONTINUE;END IF;
   h:=encode(sha256(convert_to(jsonb_build_object('body',x.body,'kind',x.kind,'media',x.media,'links',x.links)::text,'UTF8')),'hex');
   st:=CASE WHEN x.kind='unsupported' THEN 'unsupported' WHEN c.publication_mode='intake_only' THEN 'rights_unverified' WHEN x.kind IN ('photo','video') THEN 'media_pending' ELSE 'text_observed' END;
   INSERT INTO midan_dispatch.regional_content_v1(source_key,source_id,published_at,kind,observed_text,media_refs,links,evidence_sha256,preparation_state,expires_at)
   VALUES(k,p_source,x.at,x.kind,x.body,x.media,x.links,h,st,x.at+interval '48 hours')
   ON CONFLICT(source_key) DO UPDATE SET kind=excluded.kind,observed_text=excluded.observed_text,media_refs=excluded.media_refs,links=excluded.links,evidence_sha256=excluded.evidence_sha256,preparation_state=excluded.preparation_state,observed_at=t
   WHERE (midan_dispatch.regional_content_v1.evidence_sha256 IS DISTINCT FROM excluded.evidence_sha256 OR midan_dispatch.regional_content_v1.preparation_state IS DISTINCT FROM excluded.preparation_state)
   AND NOT (midan_dispatch.regional_content_v1.kind = 'video' AND (excluded.kind IN ('text','photo','unsupported') OR (excluded.kind = 'video' AND jsonb_array_length(midan_dispatch.regional_content_v1.media_refs)>0 AND jsonb_array_length(excluded.media_refs)=0)));
   IF FOUND THEN captured:=captured+1;END IF;
  END LOOP;
 END IF;
 DELETE FROM midan_dispatch.regional_content_v1 WHERE source_key IN (SELECT source_key FROM midan_dispatch.regional_content_v1 WHERE expires_at<=t LIMIT 100);
 RETURN jsonb_build_object('inserted',n,'contentSaved',captured,'excluded',rejected);
END $function$
;
do $g$ begin if (select md5(prosrc) from pg_proc where proname='queue_regional_reference_v1' and pronamespace='midan_dispatch'::regnamespace) is distinct from 'd802872941e69ff689ba92022da8b304' then raise exception 'concurrent queue_regional_reference_v1';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_dispatch.queue_regional_reference_v1()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE item record; headline text; lead text; body text; d jsonb; result text; digest text; editorial jsonb; exact_quote text;
BEGIN
 IF session_user NOT IN ('postgres','midan_dispatch_sender_login_v1') THEN RAISE insufficient_privilege; END IF;
 PERFORM 1 FROM midan_dispatch.authority WHERE id AND enabled AND legacy_publisher_stopped FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 FOR item IN
  WITH recent AS (
   SELECT r.source_id,r.label,r.channel,r.updated_at,c.source_key,c.observed_text,c.published_at,i.source_url,midan_dispatch.telegram_source_photo_refs(c.kind,c.media_refs) AS photos,c.kind AS media_kind,c.links AS media_links,
          max(j.enqueued_at) OVER (PARTITION BY r.source_id) AS last_started
   FROM midan_dispatch.regional_source_registry_v1 r
   JOIN midan_dispatch.regional_content_v1 c USING(source_id)
   JOIN midan_dispatch.intake_candidates i USING(source_key)
   LEFT JOIN LATERAL (
    SELECT max(existing.enqueued_at) enqueued_at FROM midan_dispatch.jobs existing
    WHERE existing.approved_draft->>'sourceId'=r.source_id
       AND existing.approved_draft->'regionalReference'='true'::jsonb
   ) j ON true
   WHERE r.enabled AND r.publication_mode='original_summary'
    AND c.published_at BETWEEN clock_timestamp()-interval '6 hours' AND clock_timestamp()+interval '1 minute'
    AND c.expires_at>clock_timestamp() AND c.published_at=i.published_at
    AND (c.published_at>=r.updated_at OR j.enqueued_at IS NULL)
    AND (r.source_id not in ('isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov') or (c.published_at>=r.updated_at and midan_dispatch.gov_admit_v9(r.source_id,c.observed_text,c.kind) and c.kind in ('text','photo') and not exists(select from midan_dispatch.jobs done where done.source_key=c.source_key)))
    AND length(c.observed_text) BETWEEN 20 AND 30000
    AND i.source_url='https://t.me/'||r.channel||'/'||split_part(c.source_key,':',2)
    AND c.source_key ~ '^[a-z0-9-]+:[1-9][0-9]{0,11}$'
    AND NOT (c.published_at>=timestamptz '2026-12-06T00:17:00Z' AND midan_dispatch.import_displays_fx_quote_v1(c.observed_text))
    AND NOT midan_dispatch.public_news_outside_scope_v1(r.source_id,c.source_key,c.published_at,NULL,c.observed_text)
    AND NOT midan_dispatch.excluded_source_v1(r.source_id,c.source_key,i.source_url,r.label,concat_ws(E'\n',c.observed_text,c.links::text))
    AND CASE WHEN r.source_id='isfmoisy' THEN true WHEN c.kind='text' AND c.links='[]'::jsonb AND c.media_refs='[]'::jsonb
      THEN NOT midan_dispatch.public_editorial_skip_future_v1(r.source_id,c.source_key,c.published_at,'normal',NULL,c.observed_text)
      ELSE true END
  ), newest AS (
   (SELECT DISTINCT ON (source_id) * FROM recent where source_id not in ('isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov') ORDER BY source_id,published_at DESC,source_key DESC) union all (select * from recent where source_id in ('isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov') order by published_at desc limit 12)
  )
  SELECT * FROM newest n
  WHERE (n.media_kind='text' OR n.photos<>'[]'::jsonb)
   AND NOT (n.media_kind IN ('text','unsupported') AND EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(n.media_links) AS v(url)
      WHERE v.url ~* '^https://(www[.]|m[.])?(youtube[.]com/(watch[?]|shorts/|live/|embed/)|youtu[.]be/)' 
      OR v.url ~* '[.]mp4([?]|$)'
   ))
   AND NOT EXISTS(SELECT 1 FROM midan_dispatch.jobs j WHERE j.source_key=n.source_key)
   AND NOT midan_dispatch.is_known(n.source_key,n.source_url,NULL)
   AND NOT midan_dispatch.anadolu_alias_conflict_v1(n.source_key,n.source_url)
  ORDER BY (source_id='isfmoisy') DESC,last_started ASC NULLS FIRST,published_at DESC LIMIT 19
 LOOP
  IF item.published_at>=timestamptz '2026-12-13T21:29:30Z' THEN
  editorial:=midan_dispatch.editorial_complete_clause_v3(midan_dispatch.clean_alkhabour_footer_v1(item.source_id,item.observed_text),item.label);
  ELSE
  editorial:=midan_dispatch.editorial_complete_clause_v2(midan_dispatch.clean_alkhabour_footer_v1(item.source_id,item.observed_text),item.label);
  END IF;
  IF editorial IS NULL THEN CONTINUE; END IF;
  headline:=editorial->>'title'; body:=midan_dispatch.clean_alkhabour_footer_v1(item.source_id,editorial->>'body');
  IF body ~ '(الليرة السورية.{0,40}(الدولار|اليورو)|الدولار.{0,40}عند (الشراء|البيع))' THEN CONTINUE; END IF;
  digest:=encode(sha256(convert_to(lower(regexp_replace(body,'[^ء-ي0-9 ]','','g')),'UTF8')),'hex');
  IF EXISTS(
    SELECT 1 FROM midan_dispatch.jobs j
    WHERE j.approved_draft->>'regionalExcerptSha256'=digest AND CASE WHEN item.published_at>=timestamptz '2026-12-06T13:24:40Z'
        THEN j.published_at BETWEEN item.published_at-interval '60 minutes' AND item.published_at+interval '60 minutes'
        ELSE j.published_at>clock_timestamp()-interval '24 hours' END
      AND midan_dispatch.public_story_comparison_v3(
         j.approved_draft->>'fullText',j.approved_draft->>'title',
         (SELECT split_part(left(c.observed_text,280),chr(10),1) FROM midan_dispatch.regional_content_v1 c WHERE c.source_key=j.source_key),
         body,headline,split_part(left(item.observed_text,280),chr(10),1))='equivalent'
  ) THEN CONTINUE; END IF;
  -- A second, narrow comparison for identical full first-person quotations with the same explicit speaker.
  exact_quote:=midan_dispatch.regional_exact_named_quote_key_v1(headline,body);
  IF item.published_at>=timestamptz '2026-12-10T17:07:21.194Z' AND exact_quote IS NOT NULL AND EXISTS(
    SELECT 1
    FROM midan_dispatch.regional_content_v1 c
    JOIN midan_dispatch.jobs j USING(source_key)
    WHERE c.expires_at>clock_timestamp() AND c.source_id<>item.source_id
      AND c.published_at BETWEEN (item.published_at-CASE WHEN item.published_at>=timestamptz '2026-12-10T18:41:22.152Z' THEN interval '6 hours' ELSE interval '60 minutes' END) AND item.published_at+interval '60 minutes'
      AND j.approved_draft->'regionalReference'='true'::jsonb
      AND j.state IN ('queued','claimed','sending','confirmed','uncertain')
      AND midan_dispatch.regional_exact_named_quote_key_v1(j.approved_draft->>'title',j.approved_draft->>'fullText')=exact_quote
  ) THEN CONTINUE; END IF;
  d:=jsonb_build_object('id',replace(item.source_key,':','-'),'sourceKey',item.source_key,'sourceUrl',item.source_url,'sourceId',item.source_id,
   'source',item.label,'title',headline,
   'fullText',CASE WHEN nullif(editorial->>'speaker','') IS NOT NULL AND body NOT LIKE (editorial->>'speaker')||':%' THEN (editorial->>'speaker')||':'||E'\n\n'||midan_dispatch.clean_alkhabour_footer_v1(item.source_id,coalesce(editorial->>'publicationBody',body)) ELSE body END,'editorialVersion',editorial->>'version','publishedAt',item.published_at,'priority',case when item.source_id in ('isfmoisy','sypresidency','syrianmoi','syrianmofaex1','syrmoff','symofe','syrmofh','syrmoegov') then 'high' else 'normal' end,
   'country',CASE WHEN item.source_id='anadolu-telegram' THEN '' ELSE 'سوريا' END,
   'category',CASE WHEN item.source_id='anadolu-telegram' THEN 'international' ELSE 'local' END,
   'verification','source_report','editorialApproved',true,'isOfficialDecision',false,
   'mediaRightsVerified',true,'sourceMediaKind','text','images','[]'::jsonb,'hasOriginalVideo',false,
   'regionalReference',true,'regionalPhotoRefs',item.photos,'regionalExcerptSha256',digest);
  result:=midan_dispatch.register_prepared_delivery(d::text,
   jsonb_build_object('approvalId','regional-ref-'||(d->>'id'),'rightsBasis','original_summary',
      'draftSha256',encode(sha256(convert_to(d::text,'UTF8')),'hex'),'editorialEvidence','Short attributed excerpt and canonical source link'),
   jsonb_build_object('references','[]'::jsonb,'finalCardHashes','[]'::jsonb),item.published_at+interval '6 hours');
  IF result='queued' THEN RETURN item.source_key; END IF;
 END LOOP;
 RETURN NULL;
END;
$function$
;
do $g$ begin if (select md5(prosrc) from pg_proc where proname='public_story_send_gate_v1' and pronamespace='midan_dispatch'::regnamespace) is distinct from '7e6a73727027e38601df9c97cd7de0e5' then raise exception 'concurrent public_story_send_gate_v1';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_dispatch.public_story_send_gate_v1(p_key text, p_attempt uuid, p_epoch bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE current_job midan_dispatch.jobs%ROWTYPE; original record; new_video boolean;
BEGIN
 SELECT j.* INTO current_job FROM midan_dispatch.jobs j
 WHERE j.source_key=p_key AND j.attempt=p_attempt AND j.epoch=p_epoch AND j.state='claimed' AND j.deadline>clock_timestamp();
 IF NOT FOUND OR current_job.source_key LIKE 'private-source99:%' OR current_job.approved_draft->>'sourceId'='private-source99' THEN RETURN NULL; END IF;
 IF nullif(btrim(current_job.approved_draft->>'title'),'') is null OR nullif(btrim(current_job.approved_draft->>'fullText'),'') is null OR (current_job.approved_draft->>'fullText') ~ '(\.{3,}|…|[:：،]|[[:space:]](بسبب|الذي|التي|الذين|خلال|بأن|إلى|في|على|نحو|بين|مع|من|عن))[[:space:]]*$' THEN RETURN 'excluded';END IF;
 IF current_job.approved_draft->>'sourceId'='isfmoisy' AND p_key ~ '^isfmoisy:[1-9][0-9]{0,11}$' AND current_job.approved_draft->>'sourceUrl'='https://t.me/ISFMOISY/'||split_part(p_key,':',2) AND exists(select from midan_dispatch.regional_content_v1 c join midan_dispatch.regional_source_registry_v1 r using(source_id) where r.enabled and c.source_key=p_key and c.source_id='isfmoisy' and c.published_at>=r.updated_at) THEN RETURN NULL; END IF;
 IF NOT midan_facebook.editorial_allowed_v2(current_job.approved_draft) OR midan_dispatch.public_editorial_reason_v2(current_job.approved_draft->>'sourceId',current_job.approved_draft->>'title',current_job.approved_draft->>'fullText') IS NOT NULL THEN RETURN 'excluded'; END IF;
 IF coalesce(current_job.approved_draft->>'hasOriginalVideo','false')='true' THEN RETURN NULL; END IF;
 SELECT j.source_key,j.state INTO original FROM midan_dispatch.jobs j
 WHERE j.state IN ('confirmed','sending') AND (j.state='confirmed' OR j.deadline>clock_timestamp())
 AND j.approved_draft->>'sourceId' NOT IN ('private-source99',current_job.approved_draft->>'sourceId')
 AND j.source_key NOT LIKE 'private-source99:%'
 AND j.published_at BETWEEN current_job.published_at-interval '90 minutes' AND current_job.published_at+interval '90 minutes'
 AND (coalesce(jsonb_array_length(current_job.approved_draft->'images'),0)+coalesce(jsonb_array_length(current_job.approved_draft->'regionalPhotoRefs'),0)
 <=coalesce(jsonb_array_length(j.approved_draft->'images'),0)+coalesce(jsonb_array_length(j.approved_draft->'regionalPhotoRefs'),0))
 AND midan_dispatch.story_match_v4(j.approved_draft->>'fullText',j.approved_draft->>'title',current_job.approved_draft->>'fullText',current_job.approved_draft->>'title')
 ORDER BY (j.state='confirmed') DESC,j.published_at DESC LIMIT 1;
 IF FOUND THEN RETURN original.state; END IF;
 SELECT j.* INTO current_job FROM midan_dispatch.jobs j
 JOIN midan_dispatch.regional_source_registry_v1 r ON r.source_id=j.approved_draft->>'sourceId'
 WHERE j.source_key=p_key AND j.attempt=p_attempt AND j.epoch=p_epoch
   AND j.state='claimed' AND j.deadline>clock_timestamp() AND r.enabled AND r.publication_mode='original_summary'
   AND r.source_id<>'private-source99'
   AND j.source_key LIKE r.source_id||':%' AND j.source_url LIKE 'https://t.me/'||r.channel||'/%'
   AND j.approval_proof->>'rightsBasis'='original_summary'
   AND coalesce(j.approved_draft->>'sourceMediaKind','text')='text';
 IF NOT FOUND THEN RETURN NULL; END IF;
 new_video:=coalesce(current_job.approved_draft->'hasOriginalVideo'='true'::jsonb,false);
 -- Do not suppress a richer video or a new image from today’s text-only policy.
 IF new_video OR coalesce(current_job.approved_draft->'images','[]'::jsonb)<>'[]'::jsonb
 THEN
   RETURN NULL;
 END IF;
 SELECT j.source_key,j.state INTO original
 FROM midan_dispatch.jobs j JOIN midan_dispatch.regional_source_registry_v1 r
   ON r.source_id=j.approved_draft->>'sourceId'
 WHERE j.state IN ('confirmed','sending')
   AND (j.state='confirmed' OR j.deadline>clock_timestamp())
   AND r.enabled AND r.publication_mode='original_summary' AND r.source_id<>'private-source99'
   AND r.source_id<>current_job.approved_draft->>'sourceId'
   AND j.source_key LIKE r.source_id||':%' AND j.source_url LIKE 'https://t.me/'||r.channel||'/%'
   AND j.published_at BETWEEN current_job.published_at-(CASE WHEN current_job.published_at>=timestamptz '2026-12-06T13:24:40Z' THEN interval '60 minutes' ELSE interval '6 hours' END) AND current_job.published_at+(CASE WHEN current_job.published_at>=timestamptz '2026-12-06T13:24:40Z' THEN interval '60 minutes' ELSE interval '6 hours' END)
   AND CASE midan_dispatch.public_story_comparison_v3(
     j.approved_draft->>'fullText',j.approved_draft->>'title',
     (SELECT split_part(left(c.observed_text,280),chr(10),1) FROM midan_dispatch.regional_content_v1 c WHERE c.source_key=j.source_key),
     current_job.approved_draft->>'fullText',current_job.approved_draft->>'title',
     (SELECT split_part(left(c.observed_text,280),chr(10),1) FROM midan_dispatch.regional_content_v1 c WHERE c.source_key=current_job.source_key)
   )
   WHEN 'equivalent' THEN coalesce(current_job.approved_draft->'regionalPhotoRefs','[]'::jsonb)='[]'::jsonb
   WHEN 'same_statement_covered' THEN (
     j.state='confirmed'
     AND j.published_at BETWEEN current_job.published_at-(CASE WHEN current_job.published_at>=timestamptz '2026-12-06T13:24:40Z' THEN interval '60 minutes' ELSE interval '2 hours' END) AND current_job.published_at
     AND coalesce(current_job.approved_draft->'regionalPhotoRefs','[]'::jsonb)='[]'::jsonb
   )
   ELSE false END
 ORDER BY (j.state='confirmed') DESC,j.published_at DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN original.state;
END;
$function$
;
