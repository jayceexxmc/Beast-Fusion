begin;

do $test$
declare
  manual_body text;
  hourly_body text;
begin
  if abs(public.bf_solo_raid_critical_chance(0)-0.05)>0.000000001
     or abs(public.bf_solo_raid_critical_chance(100)-0.06)>0.000000001
     or abs(public.bf_solo_raid_critical_chance(1)-0.0501)>0.000000001 then
    raise exception 'Solo Raid critical chance must start at 5%% and gain 0.01 percentage point per Luck point';
  end if;
  if public.bf_solo_raid_critical_chance(9500)<>1.0
     or public.bf_solo_raid_critical_chance(20000)<>1.0 then
    raise exception 'Solo Raid critical chance must not exceed 100%%';
  end if;

  manual_body:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
  if position('bf_care_pet_training' in manual_body)=0
     or position('for tap_index in 1..tap_count loop' in manual_body)=0
     or position('then 2 else 1 end' in manual_body)=0 then
    raise exception 'Manual Solo Raid taps must roll Luck-scaled 2x critical hits per pet per tap';
  end if;

  hourly_body:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
  if position('bf_care_pet_training' in hourly_body)=0
     or position('for tap_index in 1..taps loop' in hourly_body)=0
     or position('then 2 else 1 end' in hourly_body)=0 then
    raise exception 'Hourly Solo Raid attacks must roll Luck-scaled 2x critical hits per pet per strike';
  end if;
end
$test$;

rollback;
