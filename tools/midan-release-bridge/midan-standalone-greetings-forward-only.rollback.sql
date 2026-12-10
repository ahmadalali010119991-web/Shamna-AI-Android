SET LOCAL lock_timeout='2s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('midan_dispatch.public_editorial_skip_future_v1(text,text,timestamp with time zone,text,text,text)'::regprocedure)) <> '26ffd821994610f6bda6c5547892d5cf' THEN RAISE EXCEPTION 'Installed filter changed; no action'; END IF;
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
  AND midan_dispatch.public_editorial_reason_v2(p_source,p_title,p_body) IS NOT NULL,false) END
$function$;
