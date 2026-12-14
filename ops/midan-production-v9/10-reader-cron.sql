create or replace function midan_dispatch.wake_reader_v10() returns bigint language plpgsql security definer set search_path='' as $f$
declare ts timestamptz;n bigint;
begin
 if session_user<>'postgres' or not pg_try_advisory_xact_lock(517061910) then return null; end if;
 select activated_at into ts from midan_dispatch.regional_reader_control_v2 where enabled;
 if ts is null then return null;end if;
 if not exists(select from midan_dispatch.regional_reader_jobs_v2 where state='leased')
 and not exists(select from midan_dispatch.regional_source_registry_v1 r join midan_dispatch.facebook_video_source_permissions_v1 p using(source_id)
   left join midan_dispatch.reader_pin_schedule_v10 s on s.channel=lower(r.channel)
   where r.enabled and p.enabled and p.basis='owner_attestation' and p.attested_at<=now() and length(p.evidence)>0 and coalesce(s.next_at<=now(),true)
   and not exists(select from midan_dispatch.regional_reader_source_pins_v2 t where t.source_id=r.source_id))
 and not exists(select from midan_dispatch.regional_reader_candidates_v2(ts) v
  left join midan_dispatch.reader_retry_v10 x using(source_key)
  left join midan_dispatch.regional_video_import_v1 i on i.source_key=v.source_key and i.position=1
  left join midan_dispatch.regional_video_recovery_v1 a on a.source_key=v.source_key
  where coalesce(x.next_at<=now(),true) and coalesce(x.attempts,0)+coalesce(i.attempts,0)+coalesce(a.attempts,0)<5
   and not exists(select from midan_dispatch.regional_reader_jobs_v2 old where old.source_key=v.source_key and old.state in ('staged','excluded'))) then return null;end if;
 select net.http_post(url:='https://midan-regional-video-import.midan-khabar.workers.dev/reader-tick',headers:=jsonb_build_object('authorization','Bearer '||decrypted_secret),body:='{}'::jsonb,timeout_milliseconds:=115000) into n from vault.decrypted_secrets where name='midan_regional_import_trigger_v1';
 return n;
end $f$;
revoke all on function midan_dispatch.wake_reader_v10() from public,anon,authenticated;
select cron.schedule('midan-reader-v10','* * * * *','select midan_dispatch.wake_reader_v10()');