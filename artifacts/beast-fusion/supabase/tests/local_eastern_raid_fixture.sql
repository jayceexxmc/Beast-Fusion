-- Pre-cutover fixtures, never run against Supabase.
do $fixture$
declare starts_old timestamptz;
begin
 if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required';end if;
 starts_old:='2020-01-06 00:00:00+00';
 insert into public.bf_raid_events(id,starts_at,ends_at,boss,last_tick_at,status)
 values('e1940000-0000-4000-8000-000000000001',starts_old,starts_old+interval '168 hours','{}',starts_old,'published');
 starts_old:=date_trunc('week','2099-01-15'::timestamp) at time zone 'UTC';
 insert into public.bf_raid_events(id,starts_at,ends_at,boss,last_tick_at,status)
 values('e1940000-0000-4000-8000-000000000002',starts_old,starts_old+interval '168 hours','{}',starts_old,'published');
end $fixture$;
