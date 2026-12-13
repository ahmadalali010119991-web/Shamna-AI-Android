set local lock_timeout='2s';do $guard$ begin if (select md5(prosrc) from pg_proc where proname='editorial_complete_clause_v3' and pronamespace='midan_dispatch'::regnamespace) is distinct from 'c0d50673b80dc9ba8bd28fb810dc5937' then raise exception 'concurrent change editorial_complete_clause_v3';end if;end $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.editorial_complete_clause_v3(raw text, label text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE ln text; clean text; unit text; title text; body text := ''; units text[] := ARRAY[]::text[]; cand text; speaker text; first_unit text; publication_body text; attribution_marker text; timed_lead text; reporting_name boolean; response_context text; tail int; first_person constant text := '^(أنجزنا|انجزنا|نجحنا|أنهينا|انهينا|استكملنا|استوفينا|نعمل|قدمنا|قدّمنا|التزمنا|نلتزم|لست|لسنا|نبارك|نتمنى|نتقدم|نهنئ|نُهنّئ|نؤكد|نوضح|نرحب|نرفض|ندعو|نعلنها|ندين|نعرب|أدعو|أؤكد|تلقيت|التقيت|تلقينا|بحثنا|ناقشنا|نعلن|أعلنّا|أعلنا|اعلنا|أكدنا|اكدنا|اتفقنا|أجرينا|اجرينا|استقبلنا|منحنا|منحتُ|أمهلنا|امهلنا|قررنا|اعتمدنا|اتخذنا|نسعى|سنواصل|نقدّم|نقدم)([[:space:][:punct:]]|$)'; dangling text := '(^|[[:space:]])(من|في|إلى|الى|على|عن|مع|حتى|أن|ان|إن|بأن|الذي|التي|الذين|و|أو|بسبب|خلال|بعد|قبل|عبر|نحو|ضد|بين)$';
BEGIN
 IF raw IS NULL OR length(raw)>30000 THEN RETURN NULL; END IF;
 FOR ln IN SELECT v FROM regexp_split_to_table(raw,E'[\\r\\n]+') v LOOP
  clean := btrim(regexp_replace(replace(replace(replace(replace(replace(ln,'&quot;','"'),'&amp;','&'),'&rsquo;','’'),'&rlm;',''),'&lrm;',''),'https?://[^[:space:]]+','','gi'));
  IF clean='' OR clean ~ '^(#[^[:space:]]+[[:space:]]*)+$' OR clean ~ '^(تابعونا|اشترك|للتواصل|للاشتراك|انضموا|للمزيد|شاهد البث|مزيد من التفاصيل في)' THEN CONTINUE; END IF;
  clean:=regexp_replace(clean,'ـ[[:space:].ـ]*ـ','', 'g');
  clean:=replace(clean,'ـ','');
  clean:=regexp_replace(clean,'^[[:space:]📌🔴🟢⚡️▪️•—–]+','','g');
  clean:=regexp_replace(clean,'^#?(عاجل|عاجل جداً|عاجل جدًا)[[:space:]]*[|:：\-–—]+[[:space:]]*','','i');
  IF clean ~ '^#[^:]{1,60}:[[:space:]]*$' THEN CONTINUE; END IF;
  clean:=replace(replace(clean,'#',''),'_',' ');
  clean:=btrim(regexp_replace(clean,'[[:space:]]+',' ','g'));
  IF left(clean,length('مقتطف من '||label||' — '))='مقتطف من '||label||' — ' THEN clean:=substr(clean,length('مقتطف من '||label||' — ')+1); END IF;
  -- This source sometimes places the named interviewee before CNBC without a colon.
  -- Capture only a precise official prefix and a known outlet, never an outlet as speaker.
  IF cardinality(units)=0 AND speaker IS NULL AND clean ~* '^(حاكم|حاكمة) (مصرف (سوريا |سورية )?المركزي|المصرف المركزي)[[:space:]]+ل[[:space:]]*CNBC([[:space:]]+عربية)?[[:space:]]+[^[:space:]]' THEN
   attribution_marker:=substring(clean from '(?i)^(?:حاكم|حاكمة) (?:مصرف (?:سوريا |سورية )?المركزي|المصرف المركزي)[[:space:]]+ل[[:space:]]*CNBC(?:[[:space:]]+عربية)?[[:space:]]+');
   cand:=btrim(regexp_replace(attribution_marker,'[[:space:]]+ل[[:space:]]*CNBC([[:space:]]+عربية)?[[:space:]]*$','','i'));
   IF length(cand) BETWEEN 5 AND 115 AND cand IS DISTINCT FROM label THEN
    speaker:=cand;
    clean:=btrim(substr(clean,length(attribution_marker)+1));
   END IF;
  END IF;

  IF cardinality(units)=0 AND speaker IS NULL AND clean ~ '^[^:：]{4,170}[:：]' THEN
   attribution_marker:=substring(clean from '^[^:：]{4,170}[:：]');
   cand:=btrim(left(attribution_marker,length(attribution_marker)-1));
   response_context:=NULL;
   IF cand ~ '^رد[اًّا]* على ' THEN
    response_context:=substring(cand from '^(رد[اًّا]* على [^،,]{5,105})[،,][[:space:]]+');
    IF response_context IS NOT NULL THEN
     cand:=btrim(regexp_replace(cand,'^[^،,]+[،,][[:space:]]+',''));
    ELSE
     response_context:=substring(cand from '^(رد[اًّا]* على (?:تصريحات|تصريح) (?:حاكم|حاكمة) (?:مصرف (?:(?:سوريا|سورية) )?المركزي|المصرف المركزي)) ');
     IF response_context IS NOT NULL THEN cand:=btrim(substr(cand,length(response_context)+1)); END IF;
    END IF;
   END IF;
   IF cand ~ '[[:space:]]+(توضح|يوضح|ترد|يرد|تعلن|يعلن|تؤكد|يؤكد|تقول|يقول|في بيان(?: رسمي)?|بيان للرأي العام)$' THEN
    cand:=btrim(regexp_replace(cand,'[[:space:]]+(توضح|يوضح|ترد|يرد|تعلن|يعلن|تؤكد|يؤكد|تقول|يقول|في بيان(?: رسمي)?|بيان للرأي العام)$','','i'));
    IF cand IS DISTINCT FROM label AND length(cand) BETWEEN 4 AND 85
     AND (cand ~* '^(شام[[:space:]]*كاش|Sham[[:space:]]*Cash)$' OR cand ~ '^(شركة|مؤسسة|مصرف|بنك|هيئة|منظمة|وزارة|إدارة|مديرية|مجلس|لجنة|جمعية|مركز|نقابة|محافظة|بلدية|منصة|تطبيق|مجموعة|جامعة) [^،,:：.!؟]{2,75}$')
     AND cand !~ '(^| )(يبحث|تبحث|يلتقي|تلتقي|يستقبل|تستقبل|يعلن|تعلن|تؤكد|يؤكد)( |$)' THEN
     speaker:=cand;
     clean:=btrim(substr(clean,length(attribution_marker)+1));
     IF clean='' THEN CONTINUE; END IF;
    END IF;
   END IF;
   IF speaker IS NULL THEN response_context:=NULL; END IF;
  END IF;
  -- Only use explicit attribution in the original; never infer a person from the outlet.
  IF cardinality(units)=0 AND speaker IS NULL AND clean ~ '^[^:：]{3,115}[:：]' THEN
   attribution_marker:=substring(clean from '^[^:：]{3,115}[:：]');
   cand:=btrim(left(attribution_marker,length(attribution_marker)-1));
   cand:=regexp_replace(cand,'^(سانا|الإخبارية السورية) (نقلاً عن|نقلا عن|عن) ','');
   cand:=btrim(regexp_replace(cand,' (ل[[:space:]]*سانا|لوكالة سانا|للإخبارية السورية)$',''));
   -- Keep the role/name, not the outlet that carried the interview.
   cand:=btrim(regexp_replace(cand,'[[:space:]]+(في[[:space:]]+مقابلة[[:space:]]+)?ل[[:space:]]*CNBC([[:space:]]+عربية)?$','','i'));
   reporting_name:=cand ~ '^(قال|قالت|أكد|أكدت|أوضح|أوضحت)[[:space:]]+[ء-ي]+[[:space:]]+[ء-ي]+([[:space:]]+[ء-ي]+){0,3}$';
   IF reporting_name THEN cand:=regexp_replace(cand,'^[^[:space:]]+[[:space:]]+',''); END IF;
   IF cand IS DISTINCT FROM label AND cand !~ '(^| )(يعلن|تعلن|يؤكد|تؤكد|يبحث|تبحث|يلتقي|تلتقي|يستقبل|تستقبل|يصّرح|تصرّح)( |$)'
     AND (
       reporting_name OR (cand ~ '^((الرئيس|الرئيسة|رئيس|رئيسة|نائب|نائبة|وزير|وزيرة|مدير|مديرة|المتحدث|المتحدثة|محافظ|محافظة|قائد|قائدة|المبعوث|المبعوثة|السفير|السفيرة|الناطق|الناطقة|المندوب|المندوبة|أمين|أمينة|الأمين|الأمينة|حاكم|حاكمة|الحاكم|الحاكمة|المفوض|المفوضة|الدكتور|الدكتورة|المهندس|المهندسة) |(الداخلية|الخارجية|الدفاع|الصحة|الرئاسة) )'
         AND cardinality(string_to_array(cand,' '))>=2)
        OR cand ~ '^(وزارة |رئاسة |مجلس |هيئة |منظمة |قيادة |لجنة |المكتب الإعلامي ل|المتحدث باسم |المتحدثة باسم )'
     ) THEN
      speaker:=cand;
      clean:=btrim(substr(clean,length(attribution_marker)+1));
      IF clean='' THEN CONTINUE; END IF;
   END IF;
  END IF;
  IF length(clean)<12 OR clean !~ '[ء-ي]' OR clean ~ '^[^:]{1,60}:[[:space:]]*$' THEN CONTINUE; END IF;
  clean:=regexp_replace(clean,'[.]{2,}[[:space:]]+([^[:space:]])',': \1','g');
  clean:=regexp_replace(clean,'(^|[[:space:]])انه([[:space:]]|$)','\1أنه\2','g');
  -- Sentence units: never split at decimals or within words. Preserve punctuation and attribution.
  FOR unit IN SELECT u FROM regexp_split_to_table(clean,'(?<=[.!؟؛])[[:space:]]+') u LOOP
   unit:=btrim(unit);
   IF length(unit)>=12 AND unit ~ '[ء-ي]' THEN units:=array_append(units,unit); END IF;
  END LOOP;
 END LOOP;
 -- If a speech opens with congratulations but gives a concrete event time,
 -- headline the announcement, not the ceremonial preamble.
 IF speaker IS NOT NULL AND cardinality(units)>1
  AND units[1] ~ '^(نبارك|نهنئ|نُهنّئ|نتقدم بالتهنئة)([[:space:][:punct:]]|$)'
 THEN
   timed_lead:=substring(units[2] from '^(الاحتفال[[:space:]].{12,120}الساعة[[:space:]]+[0-9٠-٩]{1,2}([:.][0-9٠-٩]{2})?([[:space:]]+(صباح[^[:space:]،.]*|مساء[^[:space:]،.]*))?)');
   IF timed_lead IS NOT NULL AND length(speaker||': '||timed_lead)<=162 THEN
     title:=timed_lead;
     units:=units[2:cardinality(units)];
   END IF;
 END IF;
 FOREACH unit IN ARRAY units LOOP
  IF title IS NULL THEN
   cand:=btrim(regexp_replace(unit,'[.!؟؛…،:]+$','','g'));
   IF length(cand) BETWEEN 20 AND 162 AND cand !~ dangling AND unit !~ '[.…]{2,}$|…$' THEN
     title:=cand;
     IF length(cand)>100 AND cand ~ '[[:space:]]خلال[[:space:]]' THEN
       cand:=btrim(split_part(cand,' خلال ',1));
       IF length(cand) BETWEEN 45 AND 105 AND cand !~ dangling AND cand !~ '(يُرجّح|يرجح|يحتمل|يشتبه|بحسب|وفق)$' THEN title:=cand; END IF;
     END IF;

   ELSE
    -- For oversized leads choose a complete standalone clause only; otherwise defer.
    FOR cand IN SELECT btrim(v) FROM regexp_split_to_table(unit,'[،؛][[:space:]]+|[[:space:]]+[—–][[:space:]]+') v LOOP
     cand:=btrim(regexp_replace(cand,'[.!؟؛…،:]+$','','g'));
     IF length(cand) BETWEEN 35 AND 162 AND cand !~ dangling AND cand !~ '^(و|كما |حيث |إذ |وأضاف |وأوضح |وقال |وأشار |بحسب )' AND unit ~ ('^'||regexp_replace(left(cand,8),'[^ء-ي0-9 ]','','g')) THEN title:=cand; EXIT; END IF;
    END LOOP;
   END IF;
   IF title IS NULL THEN IF speaker IS NULL THEN RETURN NULL; END IF; title:=speaker; END IF;
  END IF;
  IF length(unit)>3300 THEN RETURN NULL; END IF;
  IF length(body)+length(unit)+2<=3300 THEN body:=body||CASE WHEN body='' THEN '' ELSE E'\n\n' END||unit; ELSE RETURN NULL; END IF;
 END LOOP;
 IF body ~ '[.…]{2,}$|…$|[:：،]$' OR body ~ dangling OR title IS NULL OR body='' OR title ~ dangling OR body ~ '^مقتطف من[[:space:]]' THEN RETURN NULL; END IF;
 IF speaker IS NULL AND EXISTS (SELECT 1 FROM unnest(units) u(line) WHERE line ~ first_person) THEN
   -- Explicit first-person speech with no identified speaker is not publishable.
   RETURN NULL;
 END IF;
 publication_body:=body;
 IF speaker IS NOT NULL AND response_context IS NOT NULL AND length(body)+length(response_context)+23<=3300 THEN
  publication_body:=body||E'\n\n'||'وجاء التوضيح '||response_context||'.';
 END IF;
 IF speaker IS NOT NULL THEN
   IF length(speaker||': '||title)>162 THEN
     cand:=btrim(split_part(title,'،',1));
     IF cand<>title AND length(cand)>=25 AND cand !~ dangling AND length(speaker||': '||cand)<=162
      THEN title:=cand; ELSE title:=speaker; END IF;
   END IF;
   IF title<>speaker THEN title:=speaker||': '||title; END IF;
   first_unit:=units[1];
   tail:=length(first_unit)+length(E'\n\n');
   IF btrim(regexp_replace(first_unit,'[.!؟؛…،:]+$','','g'))=substr(title,length(speaker)+3)
     AND left(body,tail)=first_unit||E'\n\n' THEN body:=substr(body,tail+1); END IF;
 END IF;
 RETURN jsonb_build_object('title',title,'body',body,'speaker',speaker,'publicationBody',publication_body,'version',CASE WHEN speaker IS NULL THEN 'complete-clause-v2' ELSE 'complete-clause-v2-attributed' END);
END $function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where proname='regional_video_items_v1' and pronamespace='midan_facebook'::regnamespace) is distinct from '524fe9e40d1706a497ddd05f798f44a2' then raise exception 'concurrent change regional_video_items_v1';end if;end $guard$;
CREATE OR REPLACE FUNCTION midan_facebook.regional_video_items_v1()
 RETURNS TABLE(message_id bigint, job jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select v.delivery_id,jsonb_build_object('messageId',v.delivery_id::text,'confirmed',true,'kind','news','priority','normal',
 'text',trim(regexp_replace(regexp_replace(regexp_replace(replace(replace(replace(midan_dispatch.clean_alkhabour_footer_v1(c.source_id,c.observed_text),'&quot;','"'),'&amp;','&'),'&rlm;',''),'(https?://[^[:space:]]+)','','g'),'#(فرات_بوست|د24|ديرالزور_24|دير_الزور_24|شبكة_الخابور|نهر_ميديا|صهيب_اليعربي)([[:space:]:：]|$)',' ','g'),'(^|\n)[[:blank:]]*(رابط اليوتيوب|المصدر الأصلي|المصدر)[[:blank:]]*:[^\n]*',' ','g'))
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
 and midan_facebook.editorial_allowed_v2(jsonb_build_object('title',split_part(c.observed_text,chr(10),1),'fullText',c.observed_text))
 and midan_dispatch.public_editorial_reason_v2(c.source_id,null,c.observed_text) is null
 and not midan_dispatch.public_news_outside_scope_v1(c.source_id,c.source_key,c.published_at,null,c.observed_text)
 and not midan_dispatch.import_displays_fx_quote_v1(c.observed_text)
 and not midan_dispatch.excluded_source_v1(r.source_id,c.source_key,'https://t.me/'||r.channel||'/'||regexp_replace(c.source_key,'^.*:',''),r.label,c.observed_text)
$function$
;
