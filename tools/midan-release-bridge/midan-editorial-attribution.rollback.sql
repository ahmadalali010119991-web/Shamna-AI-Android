SET LOCAL lock_timeout='650ms';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('midan_dispatch.editorial_complete_clause_v2(text,text)'::regprocedure)) <> 'd03cf2023298ec4fc5b172d09538a456' THEN RAISE EXCEPTION 'Attribution version changed; no rollback'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.editorial_complete_clause_v2(raw text, label text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE ln text; clean text; unit text; title text; body text := ''; units text[] := ARRAY[]::text[]; cand text; speaker text; pending_header text; first_unit text; tail int; first_person constant text := '^(تلقينا|بحثنا|ناقشنا|نعلن|أعلنّا|أعلنا|اعلنا|أكدنا|اكدنا|اتفقنا|أجرينا|اجرينا|استقبلنا|نسعى|سنواصل|نقدّم|نقدم)([[:space:][:punct:]]|$)'; dangling text := '(^|[[:space:]])(من|في|إلى|الى|على|عن|مع|حتى|أن|ان|إن|بأن|الذي|التي|الذين|و|أو|بسبب|خلال|بعد|قبل|عبر|نحو|ضد|بين)$';
BEGIN
 IF raw IS NULL OR length(raw)>30000 THEN RETURN NULL; END IF;
 FOR ln IN SELECT v FROM regexp_split_to_table(raw,E'[\\r\\n]+') v LOOP
  clean := btrim(regexp_replace(replace(replace(replace(replace(replace(ln,'&quot;','"'),'&amp;','&'),'&rsquo;','’'),'&rlm;',''),'&lrm;',''),'https?://[^[:space:]]+','','gi'));
  IF clean='' OR clean ~ '^(#[^[:space:]]+[[:space:]]*)+$' OR clean ~ '^#[^:]{1,60}:[[:space:]]*$' OR clean ~ '^(تابعونا|اشترك|للتواصل|للاشتراك|انضموا|للمزيد|شاهد البث|مزيد من التفاصيل في)' THEN CONTINUE; END IF;
  clean:=regexp_replace(clean,'ـ[[:space:].ـ]*ـ','', 'g');
  clean:=replace(clean,'ـ','');
  clean:=regexp_replace(clean,'^[[:space:]📌🔴🟢⚡️▪️•]+','','g');
  clean:=regexp_replace(clean,'^#?(عاجل|عاجل جداً|عاجل جدًا)[[:space:]]*[|:：\-–—]+[[:space:]]*','','i');
  clean:=replace(replace(clean,'#',''),'_',' ');
  clean:=btrim(regexp_replace(clean,'[[:space:]]+',' ','g'));
  IF left(clean,length('مقتطف من '||label||' — '))='مقتطف من '||label||' — ' THEN clean:=substr(clean,length('مقتطف من '||label||' — ')+1); END IF;
  -- A standalone speaker label is context, not a removable wire credit.
  IF pending_header IS NOT NULL AND clean<>'' THEN
   IF clean !~ first_person THEN
     IF pending_header !~ '^[^:]{1,60}:[[:space:]]*$' THEN
       units:=array_append(units,pending_header);
     END IF;
     speaker:=NULL;
   END IF;
   pending_header:=NULL;
  END IF;
  IF cardinality(units)=0 AND speaker IS NULL AND clean ~ '^[^:：]{12,115}[:：]$' THEN
   cand:=btrim(regexp_replace(clean,'[:：]+$','','g'));
   cand:=regexp_replace(cand,'^سانا (نقلاً عن|نقلا عن|عن) ','');
   cand:=btrim(regexp_replace(cand,' (ل[[:space:]]*سانا|لوكالة سانا)$',''));
   IF cand ~ '^(رئيس|نائب|وزير|مدير|المتحدث|محافظ|قائد|المبعوث|السفير|الناطق|المندوب|أمين|الأمين)( |$)' AND cardinality(string_to_array(cand,' '))>=4 THEN
    speaker:=cand; pending_header:=clean;
    CONTINUE;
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
   IF title IS NULL THEN RETURN NULL; END IF;
  END IF;
  IF length(unit)>435 THEN RETURN NULL; END IF;
  IF length(body)+length(unit)+2<=435 THEN body:=body||CASE WHEN body='' THEN '' ELSE E'\n\n' END||unit; ELSE EXIT; END IF;
 END LOOP;
 IF title IS NULL OR body='' OR title ~ dangling OR body ~ '^مقتطف من[[:space:]]' THEN RETURN NULL; END IF;
 IF units[1] ~ first_person THEN
   IF speaker IS NULL THEN
     -- Do not turn unassigned first-person text into the publisher's voice.
     RETURN NULL;
   END IF;
   IF length(speaker||': '||title)>162 THEN
     cand:=btrim(split_part(title,'،',1));
     IF cand=title OR length(cand)<25 OR cand ~ dangling OR length(speaker||': '||cand)>162 THEN RETURN NULL; END IF;
     title:=cand;
   END IF;
   title:=speaker||': '||title;
   first_unit:=units[1];
   tail:=length(first_unit)+length(E'\n\n');
   -- Remove only the identical lead that is fully represented in the headline.
   IF btrim(regexp_replace(first_unit,'[.!؟؛…،:]+$','','g'))=substr(title,length(speaker)+3)
     AND left(body,tail)=first_unit||E'\n\n' THEN body:=substr(body,tail+1);
   END IF;
 END IF;
 RETURN jsonb_build_object('title',title,'body',body,'version','complete-clause-v2');
END $function$
;
