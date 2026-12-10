SET LOCAL lock_timeout='2s';
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('midan_dispatch.queue_regional_reference_v1()'::regprocedure)) <> 'cda6c40c4c7b75e1e487dff1d293b956' OR md5(pg_get_functiondef('midan_dispatch.regional_exact_named_quote_key_v1(text,text)'::regprocedure)) <> '096bf5d00eca176441375fb5f1d86193' THEN RAISE EXCEPTION 'Regional queue or quote key changed; no action'; END IF;
 IF clock_timestamp()>=timestamptz '2026-12-10T18:41:22.152Z' THEN RAISE EXCEPTION 'Choose a future cutoff; no action'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION midan_dispatch.queue_regional_reference_v1()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE item record; headline text; lead text; body text; d jsonb; result text; digest text; editorial jsonb; exact_quote text;
BEGIN
 IF session_user NOT IN ('postgres','midan_dispatch_sender_login_v1') THEN RAISE insufficient_privilege; END IF;
 PERFORM 1 FROM midan_dispatch.authority WHERE id AND enabled AND legacy_publisher_stopped FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 FOR item IN
  WITH recent AS (
   SELECT r.source_id,r.label,r.channel,r.updated_at,c.source_key,c.observed_text,c.published_at,i.source_url,midan_dispatch.telegram_source_photo_refs(c.kind,c.media_refs) AS photos,c.kind AS media_kind,c.links AS media_links,
          max(j.enqueued_at) OVER (PARTITION BY r.source_id) AS last_started
   FROM midan_dispatch.regional_source_registry_v1 r
   JOIN midan_dispatch.regional_content_v1 c USING(source_id)
   JOIN midan_dispatch.intake_candidates i USING(source_key)
   LEFT JOIN LATERAL (
    SELECT max(existing.enqueued_at) enqueued_at FROM midan_dispatch.jobs existing
    WHERE existing.approved_draft->>'sourceId'=r.source_id
       AND existing.approved_draft->'regionalReference'='true'::jsonb
   ) j ON true
   WHERE r.enabled AND r.publication_mode='original_summary'
    AND c.published_at BETWEEN clock_timestamp()-interval '6 hours' AND clock_timestamp()+interval '1 minute'
    AND c.expires_at>clock_timestamp() AND c.published_at=i.published_at
    AND (c.published_at>=r.updated_at OR j.enqueued_at IS NULL)
    AND length(c.observed_text) BETWEEN 20 AND 30000
    AND i.source_url='https://t.me/'||r.channel||'/'||split_part(c.source_key,':',2)
    AND c.source_key ~ '^[a-z0-9-]+:[1-9][0-9]{0,11}$'
    AND NOT (c.published_at>=timestamptz '2026-12-06T00:17:00Z' AND midan_dispatch.import_displays_fx_quote_v1(c.observed_text))
    AND NOT midan_dispatch.public_news_outside_scope_v1(r.source_id,c.source_key,c.published_at,NULL,c.observed_text)
    AND NOT midan_dispatch.excluded_source_v1(r.source_id,c.source_key,i.source_url,r.label,concat_ws(E'\n',c.observed_text,c.links::text))
    AND CASE WHEN c.kind='text' AND c.links='[]'::jsonb AND c.media_refs='[]'::jsonb
      THEN NOT midan_dispatch.public_editorial_skip_future_v1(r.source_id,c.source_key,c.published_at,'normal',NULL,c.observed_text)
      ELSE true END
  ), newest AS (
   SELECT DISTINCT ON (source_id) * FROM recent ORDER BY source_id,published_at DESC,source_key DESC
  )
  SELECT * FROM newest n
  WHERE (n.media_kind='text' OR n.photos<>'[]'::jsonb)
   AND NOT (n.media_kind IN ('text','unsupported') AND EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(n.media_links) AS v(url)
      WHERE v.url ~* '^https://(www[.]|m[.])?(youtube[.]com/(watch[?]|shorts/|live/|embed/)|youtu[.]be/)' 
      OR v.url ~* '[.]mp4([?]|$)'
   ))
   AND NOT EXISTS(SELECT 1 FROM midan_dispatch.jobs j WHERE j.source_key=n.source_key)
   AND NOT midan_dispatch.is_known(n.source_key,n.source_url,NULL)
   AND NOT midan_dispatch.anadolu_alias_conflict_v1(n.source_key,n.source_url)
  ORDER BY last_started ASC NULLS FIRST,published_at DESC LIMIT 6
 LOOP
  editorial:=midan_dispatch.editorial_complete_clause_v2(midan_dispatch.clean_alkhabour_footer_v1(item.source_id,item.observed_text),item.label);
  IF editorial IS NULL THEN CONTINUE; END IF;
  headline:=editorial->>'title'; body:=midan_dispatch.clean_alkhabour_footer_v1(item.source_id,editorial->>'body');
  IF body ~ '(الليرة السورية.{0,40}(الدولار|اليورو)|الدولار.{0,40}عند (الشراء|البيع))' THEN CONTINUE; END IF;
  digest:=encode(sha256(convert_to(lower(regexp_replace(body,'[^ء-ي0-9 ]','','g')),'UTF8')),'hex');
  IF EXISTS(
    SELECT 1 FROM midan_dispatch.jobs j
    WHERE j.approved_draft->>'regionalExcerptSha256'=digest AND CASE WHEN item.published_at>=timestamptz '2026-12-06T13:24:40Z'
        THEN j.published_at BETWEEN item.published_at-interval '60 minutes' AND item.published_at+interval '60 minutes'
        ELSE j.published_at>clock_timestamp()-interval '24 hours' END
      AND midan_dispatch.public_story_comparison_v3(
         j.approved_draft->>'fullText',j.approved_draft->>'title',
         (SELECT split_part(left(c.observed_text,280),chr(10),1) FROM midan_dispatch.regional_content_v1 c WHERE c.source_key=j.source_key),
         body,headline,split_part(left(item.observed_text,280),chr(10),1))='equivalent'
  ) THEN CONTINUE; END IF;
  -- A second, narrow comparison for identical full first-person quotations with the same explicit speaker.
  exact_quote:=midan_dispatch.regional_exact_named_quote_key_v1(headline,body);
  IF item.published_at>=timestamptz '2026-12-10T17:07:21.194Z' AND exact_quote IS NOT NULL AND EXISTS(
    SELECT 1
    FROM midan_dispatch.regional_content_v1 c
    JOIN midan_dispatch.jobs j USING(source_key)
    WHERE c.expires_at>clock_timestamp() AND c.source_id<>item.source_id
      AND c.published_at BETWEEN (item.published_at-CASE WHEN item.published_at>=timestamptz '2026-12-10T18:41:22.152Z' THEN interval '6 hours' ELSE interval '60 minutes' END) AND item.published_at+interval '60 minutes'
      AND j.approved_draft->'regionalReference'='true'::jsonb
      AND j.state IN ('queued','claimed','sending','confirmed','uncertain')
      AND midan_dispatch.regional_exact_named_quote_key_v1(j.approved_draft->>'title',j.approved_draft->>'fullText')=exact_quote
  ) THEN CONTINUE; END IF;
  d:=jsonb_build_object('id',replace(item.source_key,':','-'),'sourceKey',item.source_key,'sourceUrl',item.source_url,'sourceId',item.source_id,
   'source',item.label,'title',headline,
   'fullText',body,'editorialVersion','complete-clause-v2','publishedAt',item.published_at,'priority','normal',
   'country',CASE WHEN item.source_id='anadolu-telegram' THEN '' ELSE 'سوريا' END,
   'category',CASE WHEN item.source_id='anadolu-telegram' THEN 'international' ELSE 'local' END,
   'verification','source_report','editorialApproved',true,'isOfficialDecision',false,
   'mediaRightsVerified',true,'sourceMediaKind','text','images','[]'::jsonb,'hasOriginalVideo',false,
   'regionalReference',true,'regionalPhotoRefs',item.photos,'regionalExcerptSha256',digest);
  result:=midan_dispatch.register_prepared_delivery(d::text,
   jsonb_build_object('approvalId','regional-ref-'||(d->>'id'),'rightsBasis','original_summary',
      'draftSha256',encode(sha256(convert_to(d::text,'UTF8')),'hex'),'editorialEvidence','Short attributed excerpt and canonical source link'),
   jsonb_build_object('references','[]'::jsonb,'finalCardHashes','[]'::jsonb),item.published_at+interval '6 hours');
  IF result='queued' THEN RETURN item.source_key; END IF;
 END LOOP;
 RETURN NULL;
END;
$function$;
