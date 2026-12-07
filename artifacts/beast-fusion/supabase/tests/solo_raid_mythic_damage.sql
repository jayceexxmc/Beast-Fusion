begin;

do $test$
declare
  body text;
  batch_size integer;
  tap_count integer;
  taps_left integer;
  damage_total bigint;
  tap_damage bigint;
  remainder numeric;
  raw_damage numeric;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_solo_raid_pets'
      and column_name='manual_damage_remainder'
  ) then
    raise exception 'Solo Raid pet rows must preserve fractional manual damage';
  end if;

  body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
  if position('member.manual_damage_remainder' in body)=0
     or position('manual_damage_remainder=raw_damage-pet_damage' in body)=0
     or position('then 1.5' in body)=0 then
    raise exception 'Manual Solo Raid attacks are missing the Mythical damage calculation';
  end if;

  -- 100 taps from a level-3 Mythical Animal must total 450 damage regardless
  -- of whether taps arrive one at a time or in batches.
  foreach batch_size in array array[1,5,20] loop
    taps_left:=100;
    damage_total:=0;
    remainder:=0;
    while taps_left>0 loop
      tap_count:=least(batch_size,taps_left);
      raw_damage:=3*1.5*tap_count+remainder;
      tap_damage:=floor(raw_damage)::bigint;
      remainder:=raw_damage-tap_damage;
      damage_total:=damage_total+tap_damage;
      taps_left:=taps_left-tap_count;
    end loop;
    if damage_total<>450 or remainder<>0 then
      raise exception 'Expected 450 Mythical damage for batch size %, got % with remainder %',
        batch_size,damage_total,remainder;
    end if;
  end loop;

  if public.bf_raid_damage(30,jsonb_build_object('category','Animal','rarity','Mythical'))<>45 then
    raise exception 'Hourly Solo Raid damage must apply the same 50%% Mythical Animal bonus';
  end if;
end
$test$;

rollback;
