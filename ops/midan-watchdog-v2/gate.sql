begin;
create temp table gate as select * from midan_facebook.tick_gate where false;
create unique index unique_minute on gate(id);
create temp table confirmations(k int);
do $$
declare accepted int; step bigint; 
begin
 foreach step in array array[100,100,99,101,101] loop
 insert into gate(id,last_slot) values(true,step) on conflict(id) do update set last_slot=excluded.last_slot where gate.last_slot<excluded.last_slot returning last_slot into accepted;
 if accepted is not null then insert into confirmations values(accepted);end if;
 end loop;
 if (select array_agg(k order by k) from confirmations)<>array[100,101] then raise exception 'gate error';end if;
end$$;
select array_agg(k order by k) accepted from confirmations;
rollback;