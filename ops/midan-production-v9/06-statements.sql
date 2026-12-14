set local lock_timeout='2s';
do $g$ begin if md5(pg_get_functiondef('midan_dispatch.story_match_v4(text,text,text,text)'::regprocedure))<>'54f62c94b8730682c7bbe47fdfe2932f' or md5(pg_get_functiondef('midan_dispatch.public_story_comparison_v3(text,text,text,text,text,text)'::regprocedure))<>'a2ef4c6bf8f5bb5ade4a998982c9c2ac' then raise exception 'concurrent update'; end if;end $g$;
create function midan_dispatch.numeric_facts_v9(t text) returns text language sql immutable set search_path='' as $n$
select string_agg(replace(x[1],'٪','%'),',' order by ord)
from regexp_matches(translate(left(t,8000),'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'([-+−]?[0-9]+(?:[.,:/٫-][0-9]+)*[%٪]?)','g') with ordinality z(x,ord)
$n$;
revoke all on function midan_dispatch.numeric_facts_v9(text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION midan_dispatch.story_match_v4(a text, ta text, b text, tb text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare l text; r text; la text; ra text; lx text[]; rx text[]; ln text; rn text;
begin
 if least(length(a),length(b))<38 or greatest(length(a),length(b))>8000 or a is null or b is null then return false;end if;
 select string_agg(x[1],',' order by ord) into ln from regexp_matches(translate(a,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'([-+−]?[0-9]+(?:[.,:/٫-][0-9]+)*[%٪]?)','g') with ordinality z(x,ord);
 select string_agg(x[1],',' order by ord) into rn from regexp_matches(translate(b,'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789'),'([-+−]?[0-9]+(?:[.,:/٫-][0-9]+)*[%٪]?)','g') with ordinality z(x,ord);
 if midan_dispatch.numeric_facts_v9(ta) is distinct from midan_dispatch.numeric_facts_v9(tb) then return false;end if;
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
 if la is null and ra is null and cardinality(lx)>=9 and cardinality(rx)>=9 then
  l:=regexp_replace(l,'^اعلنت (وزارة (التربية|الصحة|التعليم العالي|المالية)) (عن )?','\1 تعلن ');
  r:=regexp_replace(r,'^اعلنت (وزارة (التربية|الصحة|التعليم العالي|المالية)) (عن )?','\1 تعلن ');
  if l ~ '(صباح|مساء) اليوم$' and r ~ '(صباح|مساء) اليوم$' then
   l:=regexp_replace(l,'^افتتحت (وزارة (الصحة|التربية)) ','\1 تفتتح ');
   r:=regexp_replace(r,'^افتتحت (وزارة (الصحة|التربية)) ','\1 تفتتح ');
  end if;
  if l=r then return true;end if;
 end if;
 if lx=rx then return true;end if;
 -- Preserve all roles. Recognize only a report of the same meeting.
 if la is null and ra is null and cardinality(lx)>=10 and cardinality(rx)>=10 then
   if regexp_replace(l,'^(بحث|ناقش) (.{3,85}) مع (.{3,85}) (سبل|افاق|ملف|اخر|تطورات|تعزيز) ','بحث \2 مع \3 \4 ')=regexp_replace(r,'^(بحث|ناقش) (.{3,85}) مع (.{3,85}) (سبل|افاق|ملف|اخر|تطورات|تعزيز) ','بحث \2 مع \3 \4 ') then return true;end if;
 end if;
 if (select count(*) from unnest(lx) t where t in ('اليوم','امس','غدا'))<>1 or l ~ '\m(ثم|بينما|لكن|فيما|قبل|بعد|حتي|منذ|وليس|ولم|وان|بدلا|وسوف|وسيتم|ونعمل|ويعمل|وافتتاح|واغلاق)\M' or a ~ '[،؛.!؟]' or b ~ '[،؛.!؟]' then return false;end if;
 -- Only reorder a time adjunct. Keep subjects, objects, quantities and every substantive word in sequence.
 if cardinality(lx)<10 or cardinality(lx)<>cardinality(rx) then return false;end if;
 return (l ~ '\m(اليوم|امس|غدا)\M' and (select array_agg(t order by t) from unnest(lx) t where t in ('اليوم','امس','غدا'))=(select array_agg(t order by t) from unnest(rx) t where t in ('اليوم','امس','غدا'))
 and array_remove(array_remove(array_remove(lx,'اليوم'),'امس'),'غدا')=array_remove(array_remove(array_remove(rx,'اليوم'),'امس'),'غدا'));
end $function$
;
CREATE OR REPLACE FUNCTION midan_dispatch.public_story_comparison_v3(p_old_body text, p_old_title text, p_old_header text, p_new_body text, p_new_title text, p_new_header text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 WITH x AS (
  SELECT midan_dispatch.story_origin_v3(p_old_title,p_old_header) oa,
         midan_dispatch.story_origin_v3(p_new_title,p_new_header) na,
         midan_dispatch.public_story_signature_v1(p_old_body) o,
         midan_dispatch.public_story_signature_v1(p_new_body) n,
         midan_dispatch.public_story_signature_v1(p_new_title) nt
 ), v AS (
  SELECT *, CASE WHEN n ~ '^تلقي (رييس|رئيس) (مجلس )?الوزراء العراقي علي فالح الزيدي '
          THEN regexp_replace(n,'^تلقي (رييس|رئيس) (مجلس )?الوزراء العراقي علي فالح الزيدي ','تلقي ')
          ELSE regexp_replace(n,'^(قال |اعلن |اكد )?(رييس|رئيس) (مجلس )?الوزراء العراقي علي فالح الزيدي (انه )?','') END short,
   regexp_replace(o,'^(رئاسة الجمهورية العربية السورية|رئاسة الجمهورية السورية|رئاسة الجمهورية|الرئاسة السورية) ','') o_press,
   regexp_replace(n,'^(رئاسة الجمهورية العربية السورية|رئاسة الجمهورية السورية|رئاسة الجمهورية|الرئاسة السورية) ','') n_press
  FROM x
 )
 SELECT CASE
  WHEN midan_dispatch.numeric_facts_v9(p_old_body) IS DISTINCT FROM midan_dispatch.numeric_facts_v9(p_new_body)
    OR midan_dispatch.numeric_facts_v9(p_old_title) IS DISTINCT FROM midan_dispatch.numeric_facts_v9(p_new_title)
    OR ((p_old_body like '%#%' OR p_new_body like '%#%') AND midan_dispatch.story_terms_v4(p_old_body) IS DISTINCT FROM midan_dispatch.story_terms_v4(p_new_body)) THEN NULL
  WHEN oa='ambiguous' OR na='ambiguous' OR oa IS DISTINCT FROM na THEN NULL
  WHEN midan_dispatch.public_story_equivalent_v1(p_old_body,p_new_body) THEN 'equivalent'
  WHEN oa='sy:presidency' AND o_press=n_press AND o_press<>o AND n_press<>n
    AND cardinality(string_to_array(o_press,' '))>=10 THEN 'equivalent'
  WHEN oa='iq:pm:ali-faleh-al-zaidi' AND n=nt AND short<>n
    AND short ~ '^تلقي اتصالا هاتفيا من (الرئيس السوري احمد الشرع|الشرع) (وبحثا|بحثا) (العلاقات الثنائية|العلاقات الثنايية) و(التطورات الاقليمية|تطورات الاوضاع في المنطقة)$'
    AND o ~ '(^| )تلقينا اتصالا هاتفيا من (الرئيس السوري احمد الشرع|الشرع)( |$)'
    AND o ~ '(^| )بحثنا العلاقات (الثنائية|الثنايية)( |$)'
    AND o ~ '(^| )ناقشنا (التطورات الاقليمية|تطورات الاوضاع في المنطقة)( |$)'
  THEN 'same_statement_covered' ELSE NULL END
 FROM v
$function$
;