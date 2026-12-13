do $guard$ begin if (select md5(prosrc) from pg_proc where proname='editorial_allowed_v1' and pronamespace='midan_facebook'::regnamespace) is distinct from 'da339253ee548c8aaa6dbfccbb06de14' then raise exception 'policy changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION midan_facebook.editorial_allowed_v1(d jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select NOT (lower(coalesce(d->>'category','')) IN ('sport','sports','culture-and-arts','culture','arts','entertainment','lifestyle','celebrity','celebrities','fashion','music','cinema','gaming') OR txt ~ '(كره (القدم|الطايره|السله|اليد)|العاب القوي|دوري (الناشين|الناشئين|السيدات|المحترفين|برايم|السوري الممتاز)|منافسات الدوري|التعادل (السلبي|الايجابي)|يتعادل مع .{1,100} بهدف|بطوله.{0,70}(الرياضيات|العاب|كاس|رياضيه|الشطرنج)|المركز الاول.{0,120}(بطوله|مسابقه|العاب الرياضيات)|بطوله (العربيه|الدوليه).{0,30}(العاب|الرياضيات)|مهرجان (ثقافي|فني|موسيقي|سينمايي|سينمائي|شعري|ترفيهي)|امسيه (شعريه|ادبيه|موسيقيه|ثقافيه)|حفل (غنايي|غنائي|موسيقي|ترفيهي|فني)|عرض (مسرحي|سينمايي|سينمائي|ازياء)|معرض (الكتاب|الفنون|الفن التشكيلي|اللوحات|تراثي)|فعاليات (ثقافيه|ترفيهيه|فنيه|رياضيه|عيد التحرير)|فعاليه (ثقافيه|ترفيهيه|فنيه|رياضيه|شعبيه.{0,60}احتفالا)|احتفالا بعيد التحرير|مسير.{0,80}(كشفي|كشاف|بمناسبه الذكري)|فرق كشفيه|احيت.{0,60}الذكري.{0,30}للتحرير|طابعا تذكاريا|قطع.{0,20}اثريه.{0,20}نادره|دائره اثار.{0,80}قطعا اثريه|اليوم العالمي (للمراه|للمرأه|للطفل|للسعاده)|مسابقه (غناييه|غنائيه|ثقافيه|فنيه|ترفيهيه|جمال)|المنتخب.{0,42}(يفوز|يتاهل|يتعادل|يخسر|بطوله|المباراه|بهدف|كاس العالم)|مباراه.{0,36}(بهدف|المنتخب|النهائي|الدوري)|مسلسل (جديد|رمضاني)|عرض (فيلم|مسلسل)|نجوم (السينما|الفن)|اغنيه جديده|عروض (سينمائيه|مسرحيه)|نتائج مباريات)') from (select translate(regexp_replace(coalesce(d->>'title','')||' '||left(coalesce(d->>'fullText',''),1200),'[ـًٌٍَُِّْٰ]','','g'),'أإآٱىةؤئ','اااايهوي') txt) n $function$
;
set local lock_timeout='2s';
CREATE OR REPLACE FUNCTION midan_dispatch.story_terms_v4(v text) RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $x$
 WITH a AS (select translate(regexp_replace(lower(regexp_replace(v,'ـ+[.ـ]+','','g')),'[ـًٌٍَُِّْٰ؜​‎‏]','','g'),'أإآٱى٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','ااااي01234567890123456789') t),
 b as (select btrim(regexp_replace(regexp_replace(replace(replace(replace(replace(t,'"',''),'«',''),'»',''),'ديرالزور','دير الزور'),'(تنظيم +)?د[. ]*ا[. ]*ع[. ]*ش','تنظيم الدولة','g'),'[^ء-يa-z0-9]+',' ','g')) t from a),
 c as (select regexp_replace(regexp_replace(regexp_replace(regexp_replace(t,'^(عاجل |خبر عاجل )',''), '^(قال |صرح |اعلن |اكد |افاد |اوضح |مراسل الاخبارية السورية |مراسل الاخبارية |مراسل سانا )',''), 'تنظيم الدولة الارهابي( |$)','تنظيم الدولة\1'),'(^| )و ','\1و','g') t from b)
 select btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(t,'\m(اعادة فتح|اعاده فتح)\M','اعادة افتتاح','g'),'\m(اثر|جراء|بسبب)\M','بسبب','g'),'\m(اندلاع حريق|نشوب حريق)\M','حريق','g'),'\m(لقي مصرعه|لقي حتفه)\M','وفاة','g'),'\m(اصطدام|تصادم)\M','تصادم','g'),'\m(اليوم|يوم) (الاثنين|الثلاثاء|الاربعاء|الخميس|الجمعة|السبت|الاحد)\M','\2','g'),'\m(بان|ان)\M',' ','g'),' ') from c
$x$;
CREATE OR REPLACE FUNCTION midan_dispatch.story_match_v4(a text,ta text,b text,tb text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $x$
declare l text; r text; la text; ra text; lx text[]; rx text[]; ln text; rn text;
begin
 if least(length(a),length(b))<38 or greatest(length(a),length(b))>8000 or a is null or b is null then return false;end if;
 select string_agg(x[1],',' order by ord) into ln from regexp_matches(translate(a,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'([0-9]+(?:[.,:/٫-][0-9]+)*[%٪]?)','g') with ordinality z(x,ord);
 select string_agg(x[1],',' order by ord) into rn from regexp_matches(translate(b,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'([0-9]+(?:[.,:/٫-][0-9]+)*[%٪]?)','g') with ordinality z(x,ord);
 if ln is distinct from rn then return false; end if;
 l:=midan_dispatch.story_terms_v4(a);r:=midan_dispatch.story_terms_v4(b);
 la:=midan_dispatch.story_terms_v4(substring(coalesce(ta,'') from '^([^:：]{3,120})[:：]'));ra:=midan_dispatch.story_terms_v4(substring(coalesce(tb,'') from '^([^:：]{3,120})[:：]'));
 if la in ('مراسل الاخبارية','مراسل الاخبارية السورية','مراسل سانا') then la:=null;end if;
 if ra in ('مراسل الاخبارية','مراسل الاخبارية السورية','مراسل سانا') then ra:=null;end if;
 if la is distinct from ra then return false;end if;
 if la is null and ta is distinct from tb and (length(coalesce(ta,''))<40 or length(coalesce(tb,''))<40) and (position(coalesce(ta,'') in a)=0 or position(coalesce(tb,'') in b)=0) then return false;end if;
 if l ~ '^(نحن|نعمل|اكدنا|سن|اتفقنا|ندعو|نعلن|بحثنا|ناقشنا|نرفض|نواصل)' and la is null and coalesce(ta,'')<>coalesce(tb,'') then return false;end if;
 if la is not null and ta<>tb and position(la in l)<>1 and position(ra in r)<>1 and midan_dispatch.story_terms_v4(ta)<>midan_dispatch.story_terms_v4(tb) then return false;end if;
 if ta=tb and length(ta)>45 and length(l)>75 and length(r)>75 then
 l:=regexp_replace(regexp_replace(l,'^اللواء ',''),'اللواء الشهيد ','اللواء ','g');
 r:=regexp_replace(regexp_replace(r,'^اللواء ',''),'اللواء الشهيد ','اللواء ','g');
 end if;
 lx:=regexp_split_to_array(l,' +');rx:=regexp_split_to_array(r,' +');
 if cardinality(lx)<8 or cardinality(rx)<8 then return false;end if;
 if lx=rx then return true;end if;
 -- Only reorder a time adjunct. Keep subjects, objects, quantities and every substantive word in sequence.
 if cardinality(lx)<10 or cardinality(lx)<>cardinality(rx) then return false;end if;
 return (l ~ '\m(اليوم|امس|غدا)\M' and (select array_agg(t order by t) from unnest(lx) t where t in ('اليوم','امس','غدا'))=(select array_agg(t order by t) from unnest(rx) t where t in ('اليوم','امس','غدا'))
 and array_remove(array_remove(array_remove(lx,'اليوم'),'امس'),'غدا')=array_remove(array_remove(array_remove(rx,'اليوم'),'امس'),'غدا'));
end $x$;

revoke all on function midan_dispatch.story_terms_v4(text),midan_dispatch.story_match_v4(text,text,text,text) from public,anon,authenticated;
do $guard$ begin if (select md5(prosrc) from pg_proc where proname='public_story_send_gate_v1' and pronamespace='midan_dispatch'::regnamespace) is distinct from '120ff65f07f4ab8ffd5256e7dec9c046' then raise exception 'concurrent change public_story_send_gate_v1';end if;end $guard$;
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
do $guard$ begin if (select md5(prosrc) from pg_proc where proname='start_send' and pronamespace='midan_dispatch'::regnamespace) is distinct from 'dafffac4b660b02ff670c2a5929fd13f' then raise exception 'concurrent change start_send';end if;end $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.start_send(p_owner text, p_epoch bigint, p_attempt uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a midan_dispatch.authority%ROWTYPE; at_time timestamptz; budget integer; story_key text; story_match text;
BEGIN
 SELECT * INTO STRICT a FROM midan_dispatch.authority WHERE id FOR UPDATE; IF EXISTS(SELECT 1 FROM midan_dispatch.telegram_backoff_v1 WHERE id AND retry_at>clock_timestamp()) THEN RETURN false; END IF;
 at_time:=clock_timestamp();
 SELECT CASE WHEN approved_draft->'hasOriginalVideo'='true'::jsonb THEN 80 ELSE 25 END, source_key INTO budget, story_key
 FROM midan_dispatch.jobs WHERE attempt=p_attempt AND state='claimed' AND epoch=p_epoch;
 IF NOT FOUND OR NOT a.enabled OR a.owner IS DISTINCT FROM p_owner OR a.epoch IS DISTINCT FROM p_epoch
 OR a.expires_at IS NULL OR a.expires_at<at_time+make_interval(secs=>budget) THEN RETURN false; END IF;
 SELECT midan_dispatch.public_story_send_gate_v1(story_key,p_attempt,p_epoch) INTO story_match;
 IF story_match IN ('confirmed','excluded') THEN
   UPDATE midan_dispatch.jobs AS j SET state='blocked',deadline=NULL
    WHERE j.source_key=story_key AND j.attempt=p_attempt AND j.epoch=p_epoch
     AND j.state='claimed' AND j.deadline>at_time;
   RETURN false;
 ELSIF story_match='sending' THEN
   -- Keep claimed; existing short lease requeues the job without a permanent suppression.
   RETURN false;
 END IF;
 UPDATE midan_dispatch.jobs AS j SET state='sending',deadline=at_time+make_interval(secs=>budget)
 WHERE j.attempt=p_attempt AND j.epoch=p_epoch AND j.state='claimed' AND j.deadline>at_time
 AND NOT EXISTS(SELECT 1 FROM midan_dispatch.jobs WHERE state='sending')
 AND NOT midan_dispatch.is_known(j.source_key,j.source_url,j.article_id);
 RETURN FOUND;
END;
$function$
;
do $guard$ begin if (select md5(prosrc) from pg_proc where proname='start_prepared_source_send' and pronamespace='midan_dispatch'::regnamespace) is distinct from '406e1fa0090897aa107e655a39853ba2' then raise exception 'concurrent change start_prepared_source_send';end if;end $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.start_prepared_source_send(p_owner text, p_epoch bigint, p_source_key text, p_attempt uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE a midan_dispatch.authority%ROWTYPE; t timestamptz; budget integer; story_match text;
BEGIN
 SELECT * INTO STRICT a FROM midan_dispatch.authority WHERE id FOR UPDATE; IF EXISTS(SELECT 1 FROM midan_dispatch.telegram_backoff_v1 WHERE id AND retry_at>clock_timestamp()) THEN RETURN false; END IF;
 t:=clock_timestamp();
 IF NOT a.enabled OR NOT a.legacy_publisher_stopped OR a.history_verified_at IS NULL
 OR a.owner IS DISTINCT FROM p_owner OR a.epoch IS DISTINCT FROM p_epoch OR a.expires_at IS NULL THEN RETURN false; END IF;
 SELECT CASE WHEN j.approved_draft->'hasOriginalVideo'='true'::jsonb THEN 80 ELSE 25 END INTO budget
 FROM midan_dispatch.jobs j JOIN midan_dispatch.prepared_delivery p USING(source_key)
 WHERE j.source_key=p_source_key AND j.attempt=p_attempt AND j.epoch=p_epoch AND j.state='claimed'
 AND j.deadline>t AND p.revoked_at IS NULL AND p.valid_until>t
 AND p.approval_id=j.approval_proof->>'approvalId' AND p.rights_basis=j.approval_proof->>'rightsBasis'
 AND NOT midan_dispatch.is_known(j.source_key,j.source_url,j.article_id)
      AND (j.approved_draft->'hasOriginalVideo' = 'true'::jsonb OR NOT midan_dispatch.regional_video_required_v3(j.source_key))

 FOR UPDATE OF j,p;
 IF NOT FOUND OR a.expires_at<t+make_interval(secs=>budget) THEN RETURN false; END IF;
 SELECT midan_dispatch.public_story_send_gate_v1(p_source_key,p_attempt,p_epoch) INTO story_match;
 IF story_match IN ('confirmed','excluded') THEN
   UPDATE midan_dispatch.jobs AS j SET state='blocked',deadline=NULL
    WHERE j.source_key=p_source_key AND j.attempt=p_attempt AND j.epoch=p_epoch
     AND j.state='claimed' AND j.deadline>t;
   RETURN false;
 ELSIF story_match='sending' THEN
   -- Keep claimed; existing short lease requeues the job without a permanent suppression.
   RETURN false;
 END IF;
 UPDATE midan_dispatch.jobs j SET state='sending',deadline=t+make_interval(secs=>budget)
 WHERE j.source_key=p_source_key AND j.attempt=p_attempt AND j.epoch=p_epoch AND j.state='claimed';
 RETURN FOUND;
END $function$
;
