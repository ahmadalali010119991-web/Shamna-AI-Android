set local lock_timeout='2s';
create function midan_dispatch.backoff_unstarted_v4() returns trigger language plpgsql set search_path='' as $b$
begin
 if old.deadline<=clock_timestamp() and old.attempt is not null and new.attempt is null and old.message_id is null then
  new.retry_not_before:=greatest(new.retry_not_before,clock_timestamp()+interval '2 minutes');
 end if;
 return new;
end $b$;
revoke all on function midan_dispatch.backoff_unstarted_v4() from public,anon,authenticated;
create trigger backoff_unstarted_v4 before update of state on midan_dispatch.jobs for each row when (old.state='claimed' and new.state='queued') execute function midan_dispatch.backoff_unstarted_v4();