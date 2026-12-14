set local lock_timeout='2s';do $g$ begin if (select md5(prosrc) from pg_proc where proname='card_gate_predicate_v1' and pronamespace='midan_schedule'::regnamespace) is distinct from '8cbc6e6ff7b9ce172190022b878f46b9' then raise exception 'version mismatch';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_schedule.card_gate_predicate_v1(p_kind text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_kind in ('fx','gold','fuel')
     and exists(
       select 1 from midan_schedule.policy p
       cross join lateral (select midan_schedule.slot_at(p_kind,statement_timestamp()) opening) s
       where p.kind=p_kind and p.enabled and s.opening>=p.activation_at
       and not exists(select 1 from midan_schedule.dispatch d where d.kind=p_kind
          and (d.state in ('sending','uncertain') or (d.slot_at=s.opening and
             (d.state in ('sent','failed') or d.state='claimed' and d.lease_until>statement_timestamp()))))
      );
$function$
;
do $g$ begin if (select md5(prosrc) from pg_proc where proname='claim' and pronamespace='midan_schedule'::regnamespace) is distinct from 'ca787dfc02471507310fa34db9de6112' then raise exception 'version mismatch';end if;end $g$;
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
do $g$ begin if (select md5(prosrc) from pg_proc where proname='slot_at' and pronamespace='midan_schedule'::regnamespace) is distinct from '783409d6beed0cbbfa43c3a0d825a89f' then raise exception 'version mismatch';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_schedule.slot_at(p_kind text, p_now timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with x as (select p_now at time zone 'Asia/Damascus' local_now),
 slot as (select (case
  when p_kind='fx' and extract(hour from local_now) in(7,11,15,19) then date_trunc('hour',local_now)
  when p_kind in ('gold','fuel') then date_trunc('day',local_now)+interval '9 hours'
  when p_kind='awareness' then date_trunc('day',local_now)+interval '20 hours 30 minutes'
 end) at time zone 'Asia/Damascus' opening from x)
select opening from slot where p_now>=opening and p_now<opening+case when p_kind='awareness' then interval '16 minutes' else interval '56 minutes' end;
$function$
;
do $g$ begin if (select md5(prosrc) from pg_proc where proname='source_editorial_allowed_v2' and pronamespace='midan_facebook'::regnamespace) is distinct from '8b1a3b605aae790db6cabfe345a8fb24' then raise exception 'version mismatch';end if;end $g$;
CREATE OR REPLACE FUNCTION midan_facebook.source_editorial_allowed_v2(k text, u text, d jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select coalesce(k ~ '^isfmoisy:[1-9][0-9]{0,11}$' and u='https://t.me/ISFMOISY/'||split_part(k,':',2) and d->>'sourceId'='isfmoisy' and d->>'sourceKey'=k and d->>'sourceUrl'=u,false) or midan_facebook.source_editorial_allowed_v1(k,u,d) or midan_facebook.editorial_allowed_v2(d)
$function$
;
