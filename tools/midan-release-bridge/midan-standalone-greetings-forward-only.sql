SET LOCAL lock_timeout='2s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('midan_dispatch.public_editorial_skip_future_v1(text,text,timestamp with time zone,text,text,text)'::regprocedure)) <> '46114c43c7d91c18ff3b3272d8c9d9b3' THEN RAISE EXCEPTION 'Existing filter changed; no action'; END IF;
 IF clock_timestamp()>=timestamptz '2026-12-10T04:30:00Z' THEN RAISE EXCEPTION 'Choose a future cutoff; no action'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.public_editorial_skip_future_v1(p_source text, p_key text, p_published timestamp with time zone, p_priority text, p_title text, p_body text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT CASE WHEN p_published<timestamptz '2026-12-06T13:07:08Z' THEN coalesce(p_published>=timestamptz '2026-12-06T00:14:00Z'
   AND p_source IN ('sana','suhebb0','alkhabour','alekhbariahsy','anadolu-telegram','d24net','euphrats-post','nahermedia')
   AND split_part(p_key,':',1)=p_source
   AND coalesce(p_priority,'normal') IN ('normal','low')
   AND p_body IS NOT NULL
   AND midan_dispatch.public_editorial_noise_v1(
     CASE WHEN left(p_body,length(btrim(p_title)))=btrim(p_title) OR nullif(btrim(p_title),'') IS NULL
          THEN p_body ELSE concat_ws('، ',p_title,p_body) END
   ) IS NOT NULL,false)
 ELSE coalesce(p_published>=timestamptz '2026-12-06T13:07:08Z'
  AND split_part(p_key,':',1)=p_source AND p_key ~ ':[0-9]+$'
  AND coalesce(p_priority,'normal') IN ('normal','low')
  AND (midan_dispatch.public_editorial_reason_v2(p_source,p_title,p_body) IS NOT NULL
    OR (p_published>=timestamptz '2026-12-10T04:30:00Z'
      AND p_source IN ('sana','suhebb0','alkhabour','alekhbariahsy','anadolu-telegram','d24net','euphrats-post','nahermedia','aljazeera')
      AND greatest(length(coalesce(p_title,'')),length(coalesce(p_body,''))) BETWEEN 5 AND 220
      AND length(btrim(coalesce(p_title,'')||coalesce(p_body,'')))>0
      AND (coalesce(p_title,'')||coalesce(p_body,'')) !~ '[A-Za-z0-9٠-٩۰-۹#@]'
      AND NOT EXISTS (
       SELECT 1 FROM unnest(ARRAY[p_title,p_body]) AS item(t)
       WHERE nullif(btrim(t),'') IS NOT NULL
         AND btrim(regexp_replace(translate(translate(t,'ًٌٍَُِّْٰـ',''),'أإآٱى','ااااي'),'[^ء-ي]+',' ','g'))
              !~ '^(من (مدينة |محافظة )?(دير الزور|دمشق|حلب|حمص|حماة|ادلب|الحسكة|الرقة|اللاذقية|طرطوس|درعا|القنيطرة|السويداء|القامشلي) )?(اسعد الله (صباحكم|مساءكم)( متابعينا)?( جميعا)?( بكل خير)?|(صباح|مساء) الخير( يا متابعينا| للجميع| جميعا)?)$'
      )
    )),false) END
$function$;
DO $check$ BEGIN IF EXISTS(SELECT 1 FROM (SELECT label, expected, midan_dispatch.public_editorial_skip_future_v1(source,key,tick::timestamptz,prio,title,body) AS actual FROM (VALUES ('actual greeting','euphrats-post','euphrats-post:90001','2026-12-10T04:31:00Z','normal','من مدينة دير الزور : أسعد الله صباحكم متابعينا جميعا بكل خير 🌹',NULL,true),
('evening','sana','sana:90002','2026-12-10T04:31:00Z','low','مساء الخير للجميع',NULL,true),
('greeting and aid','euphrats-post','euphrats-post:90003','2026-12-10T04:31:00Z','normal','صباح الخير','افتتحت البلدية مركزًا صحيًا للنازحين في دير الزور',false),
('greeting then news','euphrats-post','euphrats-post:90004','2026-12-10T04:31:00Z','normal','صباح الخير افتتحت البلدية مركزا صحيا','',false),
('automatic tag protected','euphrats-post','euphrats-post:90005','2026-12-10T04:31:00Z','normal','صباح الخير #دير_الزور',NULL,false),
('wrong prefix','euphrats-post','private:90006','2026-12-10T04:31:00Z','normal','صباح الخير',NULL,false),
('private','private','private:90007','2026-12-10T04:31:00Z','normal','صباح الخير',NULL,false),
('priority','euphrats-post','euphrats-post:90008','2026-12-10T04:31:00Z','urgent','صباح الخير',NULL,false),
('before rollout','euphrats-post','euphrats-post:90009','2026-12-10T04:29:59Z','normal','من مدينة دير الزور : أسعد الله صباحكم متابعينا جميعا بكل خير 🌹',NULL,false),
('both fields match','nahermedia','nahermedia:90010','2026-12-10T04:31:00Z','normal','صباح الخير','أسعد الله صباحكم',true),
('actual old record','euphrats-post','euphrats-post:110665','2026-12-07T05:33:41Z','normal','من مدينة دير الزور : أسعد الله صباحكم متابعينا جميعا بكل خير 🌹',NULL,false),
('url retained','sana','sana:90012','2026-12-10T04:31:00Z','normal','صباح الخير','https://sana.sy/a',false)) t(label,source,key,tick,prio,title,body,expected)) fixtures WHERE expected IS DISTINCT FROM actual) THEN RAISE EXCEPTION 'Greeting fixture mismatch'; END IF; END $check$;
