begin;

do $test$
declare
  body text;
begin
  if abs(public.bf_raid_critical_chance(0)-0.05)>0.000000001
     or abs(public.bf_raid_critical_chance(100)-0.06)>0.000000001
     or abs(public.bf_raid_critical_chance(1)-0.0501)>0.000000001 then
    raise exception 'Room Raid critical chance must start at 5%% and gain 0.01 percentage point per Luck point';
  end if;
  if public.bf_raid_critical_chance(9500)<>1.0 then
    raise exception 'Room Raid critical chance must not exceed 100%%';
  end if;

  body:=pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure);
  if position('bf_care_pet_training' in body)=0
     or position('for tap_index in 1..(manual+automatic) loop' in body)=0
     or position('then 2 else 1 end' in body)=0
     or position('bf_raid_damage(base_damage,m.historical_pet)' in body)=0 then
    raise exception 'Room Raid hourly attacks must roll Luck-scaled 2x critical hits per tap';
  end if;
end
$test$;

rollback;
