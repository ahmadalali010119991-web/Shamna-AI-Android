set local lock_timeout='2s';
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.public_editorial_reason_v2(text,text,text)'::regprocedure)) <> '7954c33983e27b6f1fade8dc2ed6297d' then raise exception 'changed'; end if;end$g$;
CREATE OR REPLACE FUNCTION midan_dispatch.public_editorial_reason_v2(p_source text, p_title text, p_body text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE h text; b text; plain text;
  marks constant text := 'ًٌٍَُِّْٰـ';
  original constant text := 'أإآٱى';
  normalized constant text := 'ااااي';
BEGIN
 IF p_source IS NULL OR p_source NOT IN ('sana','suhebb0','alkhabour','alekhbariahsy','anadolu-telegram','d24net','euphrats-post','nahermedia','aljazeera')
    OR p_body IS NULL OR length(p_body)>8000 OR length(btrim(p_body))<12 THEN RETURN NULL; END IF;
 h:=btrim(regexp_replace(translate(translate(coalesce(nullif(btrim(p_title),''),split_part(btrim(p_body),chr(10),1)),marks,''),original,normalized),'[^ء-ي0-9٠-٩]+',' ','g'));
 b:=translate(translate(p_body,marks,''),original,normalized);
 plain:=h||' '||left(b,650);
 IF h ~ '(نباتات الزينة|ديكور المنزل|صيحات الموضة|اطلالات النجوم|وصفات المطبخ|الابراج الفلكية|حظك اليوم|كواليس مسلسل|شباك التذاكر|مهرجان سينما|امسية شعرية|معرض للفن التشكيلي|حفلة غنايية|حفل غنائي|حفلة غنائية|المباراة النها(ي|ئ)ية|الدوري (السوري|الانجليزي|الاسباني|الايطالي)|دوري ابطال|بطولة (كرة|التنس|الشطرنج)|كاس العالم لكرة|نتائج مباريات|ترتيب فرق الدوري)'
 AND plain !~ '(مصاب|قتيل|وفيات|احتجاج|حوادث|حادث|اخلاء|مستشفي|اغاثة|تحذير|خطر|حظر|منع|وفاة|اعتقال|ضحايا|انفجار|اصاب|اصيب|حريق|اغلاق|كارثة|مقتل|قتلي|جرحي|نزوح|اجلاء|انقاذ|تسمم|قصف|فساد|تحقيق قضا|مساعدات|انقطاع|تعطيل|اعادة تاهيل|التسجيل|توظيف|مشروع خدمي|خدمات عامة|جامعة|جامعات|مدرسة|مدارس|مستشف|مستوصف|تطعيم|تلقيح|مرسوم|قانون|طريق|توزيع المياه|اللاجئين|نازحين|منحة|طوارئ|اعتداء|تدافع|زلزال|امن الجمهور)'
 THEN RETURN 'non_news_feature'; END IF;
 -- The headline and lead must independently describe coverage of an event, not an outcome.
 IF h ~ '(معرض|فعال(ية|يات)|احتفال|حفل|امسية|مهرجان|تكريم)'
    AND h ~ '(بمناسبة|ذكري|اليوم العالمي|معرض (الميلاد|فني|حرفي|تراثي)|فن(ي|ية|يا)|حرف(ي|ية)|تراث(ي|ية)|تكريم)'
    AND left(b,950) ~ '(نظمت|نظم |تنظم|اقيم|تقيم|اقامت|انطلقت|انطلق|افتتح|تضمنت|يتضمن|شهدت|اقامة|معرض)' THEN
  -- In this exact roundup format the final paragraph is a separate cross-province brief.
  -- Never treat outcomes belonging to the main event as expendable.
  b:=split_part(b,E'\n\nوشهدت عدة محافظات انشطة ومبادرات بمناسبة',1);
  plain:=h||' '||regexp_replace(b,'[^ء-ي0-9٠-٩]+',' ','g');
  IF plain !~ '(مرسوم|مشروع قانون|اعتمدت|اقرت |اقر |اصدرت قرار|اصدر قرار|صدر قرار|قرار ينص|وقع[تا]? (اتفاق|مذكرة)|افتتاح (مركز|مدرسة|مستشفي|مستوصف|طريق|جسر|معبر)|افتتح[تا]? (مركز|مدرسة|مستشفي|مستوصف|طريق|معبرا?|جسر)|اطلاق (برنامج|خدمة|حملة تطعيم|حملة تلقيح)|اطلق[تا]? (برنامج|خدمة)|بدء (التسجيل|العمل|الصرف|التوزيع|التقديم)|رابط التسجيل|باب التسجيل|التقديم (عبر|حتي)|توزيع |وزع[تا]? |تخصيص |خصص[تا]? |تقديم (مساعدات|منح|خدمات مجانية)|اعفاء|زيادة الاجور|مساعدات (نقدية|غذايية|طبية)|تطعيم|تلقيح|كر(سيا|سي|اسي) متحرك|توفير فرص عمل|استغاثة|اجلاء|انقاذ|تعطيل|احتجاج|اضراب|تظاهرة|اعتقال|مقتل|ضحايا|اصاب(ة|ات)|ضحايا|اغلاق|زلزال|حريق|نازح(ون|ين))'
  THEN RETURN 'ceremonial_event_without_outcome'; END IF;
 END IF;
 -- Everyday/satire decisions apply only to a verified personal source, never to the public wire or the owner's source.
 IF p_source <> 'suhebb0' OR length(p_body)>550 OR p_body ~* '(https?://|t[.]me/|[0-9٠-٩۰-۹])' THEN RETURN NULL; END IF;
 IF midan_dispatch.public_editorial_noise_v1(p_body) IN ('occasion_greeting_only','explicit_mockery_without_news')
 THEN RETURN 'activist_chatter'; END IF;
 plain:=btrim(regexp_replace(b,'[^ء-ي]+',' ','g'));
 IF plain ~ '(^| )(عاجل|عاجلا|اعلان|بيان|قرر|قررت|قرار|تحذير|استغاثة|قصف|اطلاق|انفجار|حريق|زلزال|اعتقال|مفقود|مصابين|استقال|قال|صرح|اعلن|اكد|افاد|انتخاب|استقالة|مداهمة|اعتقل|اعتقلت|اغلق|اغلقت|فتح|افتتاح|اغلاق|اغلاقات|اصابة|مقتل|وفاة|انفصال|اجتماع|جلسة|توزيع|مساعدات|شكوي|انقطاع|اكتشاف|بدات|بدا|وثايق|كشف|تحقيق|انتهك|نفي|احتجاج|تظاهرة|منع|اعتداء)( |$)'
 THEN RETURN NULL; END IF;
 IF plain ~ '^(صباح الخير|مساء الخير|تصبحون علي خير|جمعة مباركة)( (يا )?(للجميع|جميعا|اخوتي|احبابي|اصدقايي|جماعة|شباب))?$'
    OR plain ~ '^اليوم (شربت قهوتي|مزاجي رايق|صحيت بكير|اخذت استراحة)( |$)' AND cardinality(string_to_array(plain,' '))<=11
    OR plain ~ '^يا سلام علي (هالحزب|هذا الحزب|هالجماعة)( المضحك| المضحكة| يا جماعة| المهرج| المهرجين)?$'
    OR plain ~ '^(هذا الحزب|هالحزب) صار (اضحوكة|مسخرة)( يا جماعة)?$'
 THEN RETURN 'activist_chatter'; END IF;
 RETURN NULL;
END;
$function$
;