SET LOCAL lock_timeout='650ms'; SET LOCAL statement_timeout='5s';
DO $version$ BEGIN
 IF md5(pg_get_viewdef('midan_schedule.awareness_seen'::regclass,true))<>'1915392d6724d5e3d5b41e125eae9dc8'
 OR md5(pg_get_functiondef('midan_schedule.claim(text,text,timestamp with time zone,timestamp with time zone,integer,smallint)'::regprocedure))<>'3025237c1db3fc1d1776491135a4fcb0'
 OR md5(pg_get_functiondef('midan_schedule.next_awareness_v1()'::regprocedure))<>'3f1f3f1295ccc428b32771f1656cc1a1'
 OR md5(pg_get_functiondef('midan_schedule.begin_send(uuid,text)'::regprocedure))<>'3007ffc75bdc30008e50e5ae5db8018c'
 THEN RAISE EXCEPTION 'Awareness selector changed; rebase required'; END IF;
END $version$;
CREATE OR REPLACE VIEW midan_schedule.awareness_seen AS
 SELECT awareness_legacy_use.cycle,
    awareness_legacy_use.image_id
   FROM midan_schedule.awareness_legacy_use
UNION
 SELECT dispatch.awareness_cycle AS cycle,
    dispatch.awareness_image AS image_id
   FROM midan_schedule.dispatch
  WHERE dispatch.kind = 'awareness'::text AND (dispatch.state in ('sent','uncertain') OR (dispatch.state='sending' AND dispatch.lease_until<=midan_schedule.now_utc()));
CREATE OR REPLACE FUNCTION midan_schedule.claim(p_kind text, p_digest text, p_as_of timestamp with time zone, p_valid_until timestamp with time zone, p_cycle integer DEFAULT NULL::integer, p_image smallint DEFAULT NULL::smallint)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p midan_schedule.policy; at_time timestamptz; slot timestamptz; token uuid:=gen_random_uuid(); current_row midan_schedule.dispatch; next_image smallint;
begin
 select * into p from midan_schedule.policy where kind=p_kind for update;
 if not found or not p.enabled then return null; end if;
 at_time:=midan_schedule.now_utc();
 slot:=midan_schedule.slot_at(p_kind,at_time);
 if slot is null or slot<p.activation_at or p_valid_until is null or p_valid_until<=at_time or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then return null; end if;
 if p_kind in ('fx','gold','fuel') and (p_as_of is null or p_as_of>at_time or
      (p_kind='fx' and p_as_of<at_time-interval '15 minutes') or
      (p_kind='gold' and (p_as_of at time zone 'Asia/Damascus')::date<>(at_time at time zone 'Asia/Damascus')::date)
 ) then return null; end if;
 if p_kind='fuel' and not exists(select 1 from midan_schedule.dispatch where kind='gold' and slot_at=slot and state='sent') then return null; end if;
 if p_kind<>'awareness' and (p_cycle is not null or p_image is not null) then return null; end if;
 if p_kind='awareness' then
   if p_cycle is null or p_image is null or (select count(*) from midan_schedule.awareness_assets where cycle=p_cycle)<>53 then return null; end if;
   -- Only permit the next asset of the first unfinished shuffled cycle.
   if exists (select 1 from midan_schedule.awareness_assets q where q.cycle<p_cycle and not exists(
       select 1 from midan_schedule.awareness_seen d where d.cycle=q.cycle and d.image_id=q.image_id)) then return null; end if;
   select q.image_id into next_image from midan_schedule.awareness_assets q
    where q.cycle=p_cycle and not exists(select 1 from midan_schedule.awareness_seen d where d.cycle=q.cycle and d.image_id=q.image_id)
    order by q.ordinal limit 1;
   if next_image is distinct from p_image or not exists(select 1 from midan_schedule.awareness_assets where cycle=p_cycle and image_id=p_image and digest=p_digest) then return null; end if;
 end if;
 update midan_schedule.dispatch set state='uncertain',lease_until=null,changed_at=at_time
   where kind=p_kind and state='sending' and lease_until<=at_time;
 if exists(select 1 from midan_schedule.dispatch where kind=p_kind and (state='sending' or (state='uncertain' and (p_kind<>'awareness' or slot_at>=slot)))) then return null; end if;
 select * into current_row from midan_schedule.dispatch where kind=p_kind and slot_at=slot for update;
 if found and (current_row.state<>'claimed' or current_row.lease_until>at_time) then return null; end if;
 insert into midan_schedule.dispatch(kind,slot_at,attempt,lease_until,state,asset_digest,source_as_of,asset_expires_at,awareness_cycle,awareness_image,changed_at)
 values(p_kind,slot,token,at_time+interval '45 seconds','claimed',p_digest,p_as_of,p_valid_until,p_cycle,p_image,at_time)
 on conflict(kind,slot_at) do update set attempt=excluded.attempt,lease_until=excluded.lease_until,asset_digest=excluded.asset_digest,
 source_as_of=excluded.source_as_of,asset_expires_at=excluded.asset_expires_at,awareness_cycle=excluded.awareness_cycle,awareness_image=excluded.awareness_image,changed_at=excluded.changed_at;
 return token;
end $function$
;
CREATE OR REPLACE FUNCTION midan_schedule.next_awareness_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p midan_schedule.policy; t timestamptz; slot timestamptz; answer jsonb; latest_cycle integer; previous_image smallint;
BEGIN
 t:=midan_schedule.now_utc(); slot:=midan_schedule.slot_at('awareness',t);
 IF slot IS NULL THEN RETURN NULL; END IF;
 FOR pass IN 1..2 LOOP
  IF pass=2 THEN
   SELECT * INTO p FROM midan_schedule.policy WHERE kind='awareness' FOR UPDATE;
   t:=midan_schedule.now_utc(); slot:=midan_schedule.slot_at('awareness',t);
  ELSE SELECT * INTO p FROM midan_schedule.policy WHERE kind='awareness';
  END IF;
  IF NOT FOUND OR NOT p.enabled OR slot IS NULL OR slot<p.activation_at OR EXISTS(SELECT 1 FROM midan_schedule.dispatch d WHERE d.kind='awareness' AND ((d.state='sending' AND (d.lease_until IS NULL OR d.lease_until>t)) OR (d.state='uncertain' AND d.slot_at>=slot) OR (d.slot_at=slot AND (d.state<>'claimed' OR d.lease_until>t)))) THEN RETURN NULL; END IF;
  IF pass=1 AND EXISTS(SELECT 1 FROM midan_schedule.dispatch d WHERE d.kind='awareness' AND d.state='claimed' AND d.slot_at<slot AND d.lease_until<=t) THEN CONTINUE; END IF;
  IF pass=2 THEN
   UPDATE midan_schedule.dispatch d SET state='failed',lease_until=NULL,changed_at=t WHERE d.kind='awareness' AND d.state='claimed' AND d.slot_at<slot AND d.lease_until<=t;
  END IF;
  SELECT jsonb_build_object('cycle',q.cycle,'image',q.image_id,'digest',q.digest,'closeAt',slot+interval '16 minutes') INTO answer FROM midan_schedule.awareness_assets q WHERE NOT EXISTS(SELECT 1 FROM midan_schedule.awareness_seen o WHERE o.cycle=q.cycle AND o.image_id=q.image_id) AND (SELECT count(*) FROM midan_schedule.awareness_assets x WHERE x.cycle=q.cycle)=53 ORDER BY q.cycle,q.ordinal LIMIT 1;
  IF FOUND THEN RETURN answer; END IF;
 END LOOP;
 SELECT max(cycle) INTO latest_cycle FROM midan_schedule.awareness_assets;
 IF latest_cycle IS NULL OR latest_cycle>=2147483647 OR (SELECT count(*) FROM midan_schedule.awareness_assets WHERE cycle=1)<>53 OR EXISTS(SELECT 1 FROM midan_schedule.awareness_assets GROUP BY cycle HAVING count(*)<>53) OR EXISTS(SELECT 1 FROM midan_schedule.awareness_assets q WHERE NOT EXISTS(SELECT 1 FROM midan_schedule.awareness_seen o WHERE o.cycle=q.cycle AND o.image_id=q.image_id)) THEN RETURN NULL; END IF;
 SELECT d.awareness_image INTO previous_image FROM midan_schedule.dispatch d WHERE kind='awareness' AND state='sent' ORDER BY slot_at DESC LIMIT 1;
 IF NOT FOUND THEN SELECT image_id INTO previous_image FROM midan_schedule.awareness_legacy_use WHERE telegram_mid IS NOT NULL ORDER BY observed_slot DESC LIMIT 1; END IF;
 INSERT INTO midan_schedule.awareness_assets(cycle,ordinal,image_id,digest) SELECT latest_cycle+1,(row_number() OVER (ORDER BY (a.image_id IS NOT DISTINCT FROM previous_image),gen_random_uuid()))::smallint,a.image_id,a.digest FROM midan_schedule.awareness_assets a WHERE a.cycle=1;
 SELECT jsonb_build_object('cycle',q.cycle,'image',q.image_id,'digest',q.digest,'closeAt',slot+interval '16 minutes') INTO answer FROM midan_schedule.awareness_assets q WHERE q.cycle=latest_cycle+1 AND q.ordinal=1;
 RETURN answer;
END $function$
;
CREATE OR REPLACE FUNCTION midan_schedule.begin_send(p_attempt uuid, p_digest text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare kind_value text; t timestamptz; p midan_schedule.policy;
begin
 select kind into kind_value from midan_schedule.dispatch where attempt=p_attempt;
 if not found then return false; end if;
 select * into strict p from midan_schedule.policy where kind=kind_value for update;
 if not p.enabled then return false; end if;
 t:=midan_schedule.now_utc();
 update midan_schedule.dispatch d set state='sending',lease_until=t+interval '90 seconds',changed_at=t
 where d.attempt=p_attempt and d.asset_digest=p_digest and d.state='claimed'
   and d.lease_until>t and d.asset_expires_at>t and d.slot_at=midan_schedule.slot_at(kind_value,t) and d.slot_at>=p.activation_at
   and (kind_value<>'fx' or d.source_as_of>=t-interval '15 minutes')
   and (kind_value<>'gold' or (d.source_as_of at time zone 'Asia/Damascus')::date=(t at time zone 'Asia/Damascus')::date)
   and not exists(select 1 from midan_schedule.dispatch other where other.kind=kind_value and (other.state='sending' or (other.state='uncertain' and (kind_value<>'awareness' or other.slot_at>=d.slot_at))));
 return found;
end $function$
;
