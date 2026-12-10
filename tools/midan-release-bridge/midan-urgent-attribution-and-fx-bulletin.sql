SET LOCAL lock_timeout='2s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('midan_dispatch.editorial_complete_clause_v2(text,text)'::regprocedure)) <> 'd03cf2023298ec4fc5b172d09538a456' OR md5(pg_get_functiondef('midan_dispatch.import_displays_fx_quote_v1(text)'::regprocedure)) <> '5b7281ce9d10fa554b864b35a6638064' THEN RAISE EXCEPTION 'Existing editorial functions changed; no action'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.editorial_complete_clause_v2(raw text, label text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE ln text; clean text; unit text; title text; body text := ''; units text[] := ARRAY[]::text[]; cand text; speaker text; first_unit text; attribution_marker text; timed_lead text; reporting_name boolean; tail int; first_person constant text := '^(لست|لسنا|نبارك|نتمنى|نتقدم|نهنئ|نُهنّئ|نؤكد|نوضح|نرحب|نرفض|ندعو|نعلنها|ندين|نعرب|أدعو|أؤكد|تلقيت|التقيت|تلقينا|بحثنا|ناقشنا|نعلن|أعلنّا|أعلنا|اعلنا|أكدنا|اكدنا|اتفقنا|أجرينا|اجرينا|استقبلنا|نسعى|سنواصل|نقدّم|نقدم)([[:space:][:punct:]]|$)'; dangling text := '(^|[[:space:]])(من|في|إلى|الى|على|عن|مع|حتى|أن|ان|إن|بأن|الذي|التي|الذين|و|أو|بسبب|خلال|بعد|قبل|عبر|نحو|ضد|بين)$';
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
  -- Only use explicit attribution in the original; never infer a person from the outlet.
  IF cardinality(units)=0 AND speaker IS NULL AND clean ~ '^[^:：]{3,115}[:：]' THEN
   attribution_marker:=substring(clean from '^[^:：]{3,115}[:：]');
   cand:=btrim(left(attribution_marker,length(attribution_marker)-1));
   cand:=regexp_replace(cand,'^(سانا|الإخبارية السورية) (نقلاً عن|نقلا عن|عن) ','');
   cand:=btrim(regexp_replace(cand,' (ل[[:space:]]*سانا|لوكالة سانا|للإخبارية السورية)$',''));
   reporting_name:=cand ~ '^(قال|قالت|أكد|أكدت|أوضح|أوضحت)[[:space:]]+[ء-ي]+[[:space:]]+[ء-ي]+([[:space:]]+[ء-ي]+){0,3}$';
   IF reporting_name THEN cand:=regexp_replace(cand,'^[^[:space:]]+[[:space:]]+',''); END IF;
   IF cand IS DISTINCT FROM label AND cand !~ '(^| )(يعلن|تعلن|يؤكد|تؤكد|يبحث|تبحث|يلتقي|تلتقي|يستقبل|تستقبل|يصّرح|تصرّح)( |$)'
     AND (
       reporting_name OR (cand ~ '^((الرئيس|الرئيسة|رئيس|رئيسة|نائب|نائبة|وزير|وزيرة|مدير|مديرة|المتحدث|المتحدثة|محافظ|محافظة|قائد|قائدة|المبعوث|المبعوثة|السفير|السفيرة|الناطق|الناطقة|المندوب|المندوبة|أمين|أمينة|الأمين|الأمينة|المفوض|المفوضة|الدكتور|الدكتورة|المهندس|المهندسة) |(الداخلية|الخارجية|الدفاع|الصحة|الرئاسة) )'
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
  IF length(unit)>435 THEN RETURN NULL; END IF;
  IF length(body)+length(unit)+2<=435 THEN body:=body||CASE WHEN body='' THEN '' ELSE E'\n\n' END||unit; ELSE EXIT; END IF;
 END LOOP;
 IF title IS NULL OR body='' OR title ~ dangling OR body ~ '^مقتطف من[[:space:]]' THEN RETURN NULL; END IF;
 IF speaker IS NULL AND units[1] ~ first_person THEN
   -- Explicit first-person speech with no identified speaker is not publishable.
   RETURN NULL;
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
 RETURN jsonb_build_object('title',title,'body',body,'version',CASE WHEN speaker IS NULL THEN 'complete-clause-v2' ELSE 'complete-clause-v2-attributed' END);
END $function$;
CREATE OR REPLACE FUNCTION midan_dispatch.import_displays_fx_quote_v1(p_text text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE norm text; line text; prev text:=''; block text; rate_header boolean; price constant text:='[0-9]{1,8}([.,][0-9]{1,8}){0,2}'; cur constant text:='(الدولار( الامريكي)?|دولار(ا)?|اليورو|يورو|الليرة التركية|ليرة تركية|الليرة السورية|ليرة سورية|الدينار العراقي|دينار عراقي|الريال السعودي|ريال سعودي|usd|eur|try|syp|iqd|sar)'; fiat constant text:='(ليرة سورية|ليرات سورية|الليرة السورية|ليره سوريه|ل[.]? ?س|syp)'; sides constant text:='(شراء|الشراء|مبيع|المبيع|بيع|البيع)';
BEGIN
 IF p_text IS NULL OR length(p_text)>32000 THEN RETURN false; END IF;
 norm:=lower(translate(regexp_replace(p_text,'[ًٌٍَُِّْٰـ]','','g'),'أإآٱى٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫٬','ااااي01234567890123456789.,'));
 norm:=regexp_replace(norm,'https?://[^[:space:]]+','','gi');
 norm:=regexp_replace(norm,'([0-9]+)[[:blank:]]+[%٪]','\1%','g');
 rate_header:=norm ~ '(اسعار الصرف|سعر الصرف|اسعار العملات|نشرة الصرف|نشرة اسعار العملات|الدولار مقابل الليرة|الليرة مقابل الدولار)';
 -- A standalone dated price bulletin remains a price post even when rates are only in the image.
 FOR line IN SELECT btrim(v) FROM regexp_split_to_table(norm,E'[\r\n]+') v LOOP
  line:=btrim(regexp_replace(replace(replace(line,'#',''),'_',' '),'[[:blank:]]+',' ','g'));
  IF line ~ '^(نشرة )?اسعار (الذهب و[[:blank:]]*)?العملات (مقابل|امام) (الليرة السورية|الليرة)( في (محافظة |مدينة )?[ء-ي]+( [ء-ي]+){0,3})?[[:blank:]]+[0-9]{1,2}[[:blank:]]*[/.-][[:blank:]]*[0-9]{1,2}[[:blank:]]*[/.-][[:blank:]]*[0-9]{4}[.]?$'
     AND norm !~ '(قال|صرح|قررت|قرار|يتوقع|ارتفاع|انخفاض|تراجع|تحسن|اعلن|تقرير|تحليل|تغير|تقلبات)' THEN RETURN true; END IF;
 END LOOP;
 FOR line IN SELECT btrim(v) FROM regexp_split_to_table(norm,E'[\r\n]+') v LOOP
   IF line='' THEN CONTINUE; END IF;
   -- A nearby currency label lets split table rows ("دولار"/"شراء ...") count.
   block:=left(prev,100)||' '||left(line,500);
   -- Do not use percentage moves or aggregate totals as unit prices.
   block:=regexp_replace(block,'[0-9]+([.,][0-9]+)*[%٪]',' ','g');
   block:=regexp_replace(block,'[0-9]+([.,][0-9]+)*[[:blank:]]+(الف|الاف|مليون|ملايين|مليار|مليارات)([[:blank:]]|$)',' ','g');
   IF block ~ (cur||'.{0,65}'||sides||'[: =،-]*'||price)
    OR block ~ (sides||'[: =،-]*'||price||'.{0,30}'||sides||'[: =،-]*'||price)
       AND (rate_header OR block ~ cur)
    OR block ~ (cur||'[: =،-]+(بسعر +)?'||price||'[[:blank:]،-]+'||fiat||'([^ء-يa-z]|$)')
    OR block ~ (cur||'[: =،-]*'||price||'[[:blank:]]*[/–-][[:blank:]]*'||price||'([^0-9]|$)')
    OR block ~ (cur||'.{0,38}(يساوي|يعادل|بلغ|سجل|عند|مقابل)[[:blank:]:=]+'||price||'[[:blank:]،-]+'||fiat||'([^ء-يa-z]|$)')
    OR (rate_header AND block ~ (cur||'[: =،]+([0-9]{3,8}|[0-9]{1,3}([.,][0-9]{3}){1,2})([[:blank:]،/]|$)'))
   THEN RETURN true; END IF;
   prev:=line;
 END LOOP;
 RETURN false;
END
$function$;
DO $smoke$ BEGIN
 IF coalesce(midan_dispatch.editorial_complete_clause_v2(E'#عاجل | الرئيس سامر منصور:\n\nلست راضيًا عن نتيجة المفاوضات الجارية حول الاتفاق.','مصدر عام')->>'title','') NOT LIKE 'الرئيس سامر منصور:%' THEN RAISE EXCEPTION 'Explicit speaker was lost'; END IF;
 IF midan_dispatch.editorial_complete_clause_v2('لست راضيًا عن نتيجة المفاوضات الجارية حول الاتفاق.','مصدر عام') IS NOT NULL THEN RAISE EXCEPTION 'Unattributed speech was accepted'; END IF;
 IF NOT midan_dispatch.import_displays_fx_quote_v1(E'#د24:\nأسعار #الذهب و #العملات مقابل #الليرة_السورية في محافظة #ديرالزور 12/10 /2026.\n#اليورو')
 OR midan_dispatch.import_displays_fx_quote_v1('قررت الحكومة مراجعة أسعار العملات مقابل الليرة السورية خلال دراسة اقتصادية') THEN RAISE EXCEPTION 'Price bulletin regression'; END IF;
END $smoke$;
