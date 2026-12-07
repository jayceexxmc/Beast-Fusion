begin;

create or replace function public.bf_raid_critical_chance(p_luck_points bigint)
returns double precision
language sql
immutable
set search_path=public,pg_temp
as $function$
  select public.bf_solo_raid_critical_chance(p_luck_points)
$function$;

revoke all on function public.bf_raid_critical_chance(bigint) from public,anon,authenticated,service_role;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure);

  if position('bf_raid_critical_chance' in body)=0
     or position('for tap_index in 1..(manual+automatic) loop' in body)=0
     or position('bf_raid_damage(base_damage,m.historical_pet)' in body)=0 then
    old_text:='i integer;manual integer;automatic integer;';
    occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
    if occurrences<>1 then raise exception 'Unexpected Room Raid advancement declarations: % matches',occurrences; end if;
    new_text:='i integer;manual integer;automatic integer;tap_index integer;luck_points bigint;critical_chance double precision;base_damage bigint;';
    body:=replace(body,old_text,new_text);

    old_text:=$pattern$amount:=public\.bf_raid_damage\(\s*\(manual\+automatic\)::bigint\*\(m\.historical_pet->>'level'\)::integer\*power\(2,boost_count\)::bigint,m\.historical_pet\);$pattern$;
    new_text:=$replacement$luck_points:=coalesce((select t.luck_points from public.bf_care_pet_training t
     where t.user_id=m.user_id and t.card_id=(m.historical_pet->>'id')::uuid),0);
    critical_chance:=public.bf_raid_critical_chance(luck_points);
    base_damage:=0;
    for tap_index in 1..(manual+automatic) loop
     base_damage:=base_damage
      +(m.historical_pet->>'level')::integer*power(2,boost_count)::bigint
       *case when random()<critical_chance then 2 else 1 end;
    end loop;
    amount:=public.bf_raid_damage(base_damage,m.historical_pet);$replacement$;
    body:=regexp_replace(body,old_text,new_text);
    if body=pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure) then
      raise exception 'Room Raid damage calculation did not match the known safe pattern';
    end if;

    if position('bf_care_pet_training' in body)=0
       or position('bf_raid_critical_chance' in body)=0
       or position('for tap_index in 1..(manual+automatic) loop' in body)=0
       or position('bf_raid_damage(base_damage,m.historical_pet)' in body)=0 then
      raise exception 'Room Raid Luck-scaled critical damage was not installed';
    end if;
    execute body;
  end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
