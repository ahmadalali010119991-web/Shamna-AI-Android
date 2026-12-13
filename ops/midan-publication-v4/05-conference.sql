set local lock_timeout='2s';
do $g$ begin if (select md5(prosrc) from pg_proc where proname='story_match_v4' and pronamespace='midan_dispatch'::regnamespace) is distinct from '1999c012c822bbf18761dc7093a36dba' then raise exception 'concurrent matching update';end if;end $g$;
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
