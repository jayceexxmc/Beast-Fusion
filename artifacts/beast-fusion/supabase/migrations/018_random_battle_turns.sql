begin;
-- Independent, unbiased server draws. Repeats are valid, not a shuffled preset.
create or replace function public.bf_random_schedule() returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare schedule jsonb:='[]';i integer;
begin
 for i in 1..6 loop
  schedule:=schedule||jsonb_build_array(jsonb_build_object(
   'biome',(array['Air','Water','Earth'])[public.bf_random_int(3)+1],
   'rank',(array['Highest','Lowest'])[public.bf_random_int(2)+1]));
 end loop;
 return schedule;
end $$;
revoke all on function public.bf_random_schedule() from public,anon,authenticated;
-- Retain the legacy argument for compatibility, but never honor client schedules.
create or replace function public.bf_check_schedule(p_schedule jsonb)
returns jsonb language sql volatile security definer set search_path=public,pg_temp as $$
 select public.bf_random_schedule()
$$;
do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_solo_start(text,text,uuid,jsonb)'::regprocedure);
 anchor:=$old$v_schedule := coalesce(p_schedule,
    '[{"biome":"Air","rank":"Highest"},{"biome":"Water","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Air","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Water","rank":"Lowest"}]'::jsonb);$old$;
 if position(anchor in definition)=0 and position('v_schedule := public.bf_random_schedule();' in definition)=0 then raise exception 'Unexpected solo schedule initializer';end if;
 execute replace(definition,anchor,'v_schedule := public.bf_random_schedule();');
 definition:=pg_get_functiondef('public.bf_start(uuid)'::regprocedure);
 anchor:=$old$update public.bf_rooms set status='active',version=version+1 where id=p_room;$old$;
 if position(anchor in definition)=0 and position('schedule=public.bf_random_schedule()' in definition)=0 then raise exception 'Unexpected online match starter';end if;
 -- Draw at actual start, so inspecting/abandoning a waiting lobby cannot pick turns.
 execute replace(definition,anchor,$new$update public.bf_rooms set status='active',schedule=public.bf_random_schedule(),version=version+1 where id=p_room;$new$);
 definition:=pg_get_functiondef('public.bf_resolve(uuid)'::regprocedure);
 anchor:=$old$reveal_until=clock_timestamp()+interval '2 seconds'$old$;
 if position(anchor in definition)=0 and position($new$reveal_until=clock_timestamp()+interval '5 seconds'$new$ in definition)=0 then raise exception 'Unexpected reveal duration';end if;
 execute replace(definition,anchor,$new$reveal_until=clock_timestamp()+interval '5 seconds'$new$);
end $patch$;
notify pgrst,'reload schema';
commit;
