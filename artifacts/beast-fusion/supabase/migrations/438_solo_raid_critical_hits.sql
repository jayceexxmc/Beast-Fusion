begin;

create or replace function public.bf_solo_raid_critical_chance(p_luck_points bigint)
returns double precision
language sql
immutable
set search_path=public,pg_temp
as $function$
  select least(
    1.0::double precision,
    0.01::double precision
      + greatest(0::bigint,coalesce(p_luck_points,0))::double precision * 0.0001::double precision
  )
$function$;

revoke all on function public.bf_solo_raid_critical_chance(bigint) from public,anon,authenticated,service_role;

do $patch$
declare
  body text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);

  old_text:='tap_count integer;';
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>1 then raise exception 'Unexpected Solo Raid tap declaration: % matches',occurrences; end if;
  new_text:='tap_count integer;tap_index integer;luck_points bigint;critical_chance double precision;';
  body:=replace(body,old_text,new_text);

  old_text:=$old$  raw_damage:=(coalesce(nullif(member.pet->>'level','')::numeric,0)
   *case when member.pet->>'category'='Animal'
      and lower(coalesce(member.pet->>'rarity','')) in ('mythical','mythic') then 1.5
      else coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1) end
   *tap_count)+coalesce(member.manual_damage_remainder,0);
  if raw_damage<=0 then continue;end if;$old$;
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>1 then raise exception 'Unexpected Solo Raid manual-tap damage loop: % matches',occurrences; end if;
  new_text:=$new$  raw_damage:=coalesce(member.manual_damage_remainder,0);
  luck_points:=coalesce((select t.luck_points from public.bf_care_pet_training t
   where t.user_id=uid and t.card_id=member.card_id),0);
  critical_chance:=public.bf_solo_raid_critical_chance(luck_points);
  for tap_index in 1..tap_count loop
   raw_damage:=raw_damage+coalesce(nullif(member.pet->>'level','')::numeric,0)
    *case when member.pet->>'category'='Animal'
       and lower(coalesce(member.pet->>'rarity','')) in ('mythical','mythic') then 1.5
       else coalesce(nullif(member.pet->>'damage_multiplier','')::numeric,1) end
    *case when random()<critical_chance then 2 else 1 end;
  end loop;
  if raw_damage<=0 then continue;end if;$new$;
  body:=replace(body,old_text,new_text);
  execute body;

  body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);

  old_text:='taps integer;damage bigint;actual_damage bigint;';
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly damage declaration: % matches',occurrences; end if;
  new_text:='taps integer;tap_index integer;luck_points bigint;critical_chance double precision;raw_damage numeric;damage bigint;actual_damage bigint;';
  body:=replace(body,old_text,new_text);

  old_text:=$old$    taps:=public.bf_random_int(91)+10;
    damage:=floor(taps*(pet_value->>'level')::numeric*coalesce((pet_value->>'damage_multiplier')::numeric,1))::bigint;$old$;
  occurrences:=(length(body)-length(replace(body,old_text,'')))/length(old_text);
  if occurrences<>1 then raise exception 'Unexpected Solo Raid hourly attack calculation: % matches',occurrences; end if;
  new_text:=$new$    taps:=public.bf_random_int(91)+10;
    luck_points:=coalesce((select t.luck_points from public.bf_care_pet_training t
     where t.user_id=d.user_id and t.card_id=member.card_id),0);
    critical_chance:=public.bf_solo_raid_critical_chance(luck_points);
    raw_damage:=0;
    for tap_index in 1..taps loop
     raw_damage:=raw_damage+(pet_value->>'level')::numeric
      *coalesce((pet_value->>'damage_multiplier')::numeric,1)
      *case when random()<critical_chance then 2 else 1 end;
    end loop;
    damage:=floor(raw_damage)::bigint;$new$;
  body:=replace(body,old_text,new_text);

  if position('bf_solo_raid_critical_chance' in body)=0
     or position('for tap_index in 1..taps loop' in body)=0 then
    raise exception 'Solo Raid hourly critical hit calculation was not installed';
  end if;
  execute body;
end
$patch$;

notify pgrst,'reload schema';
commit;
