set local lock_timeout='3s';
do $check$ begin
if (select md5(prosrc) from pg_proc where oid='midan_dispatch.facebook_delivery_video_source_v1(bigint)'::regprocedure) is distinct from '8e95758259ff294f234ba288900880df' then raise exception 'revision changed';end if;end $check$;
CREATE OR REPLACE FUNCTION midan_dispatch.facebook_delivery_video_source_v1(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; original_text text;
begin
 if session_user not in ('postgres','midan_dispatch_sender_login_v1') then raise insufficient_privilege;end if;
 if p_id<1000000000000 then result:=midan_dispatch.facebook_video_source_v1(p_id);else
 if p_id>=2000000000000 then
 select jsonb_build_object('messageId',j.delivery_id,'sourceKey',j.source_key,'position',30,'bytes',g.bytes,'revision',j.revision,'sha256',j.revision,'regional',true,'group',true,'clips',j.manifest)
 into result from midan_facebook.regional_video_group_jobs_v1 j join midan_facebook.regional_video_group_ready_v1 g on g.source_key=j.source_key and g.revision=j.revision and g.manifest=j.manifest
 where j.delivery_id=p_id and exists(select 1 from midan_facebook.regional_video_group_items_v1() a where a.message_id=p_id);
 return result;
 end if;
 
 select jsonb_build_object('messageId',v.delivery_id,'sourceKey',v.source_key,'position',v.position,'bytes',i.bytes,'revision',v.revision,'sha256',v.sha256,'regional',true)
 into result from midan_facebook.regional_video_jobs_v1 v join midan_dispatch.regional_video_import_v1 i on i.source_key=v.source_key and i.position=v.position and i.sha256=v.sha256
 where v.delivery_id=p_id and exists(select 1 from midan_facebook.regional_video_items_v1() a where a.message_id=p_id);
 end if;
 if result is null then return null; end if;
 if result->>'sourceKey' like 'private-source99:%' then
   select payload->>'text' into original_text from midan_dispatch.owner_webhook_inbox_v1 where message_id=split_part(result->>'sourceKey',':',2)::bigint order by captured_at desc limit 1;
 else
   select observed_text into original_text from midan_dispatch.regional_content_v1 where source_key=result->>'sourceKey';
 end if;
 if nullif(original_text,'') is null then
   select job->>'text' into original_text from midan_facebook.delivery_items_v1 where message_id=p_id;
 end if;
 if regexp_replace(original_text,'[؜​‌‍‎‏‪-‮⁦-⁩﻿ـً-ٟ]','','g') ~ '^[[:space:]#]*ال[إا]خبارية[[:space:]_]+السورية([[:space:][:punct:]،؛؟…]|$)' then return result||jsonb_build_object('originalCaption',original_text);end if;
 return result;
end $function$;
