begin;

do $test$
declare v_definition text;
begin
  if public.bf_roguelite_rp_only_chance(1)<>0.70
    or public.bf_roguelite_rp_only_chance(2)<>0.50
    or public.bf_roguelite_rp_only_chance(3)<>0.25
    or public.bf_roguelite_rp_only_chance(4)<>0.10
    or public.bf_roguelite_rp_only_chance(5)<>0.05
    or public.bf_roguelite_rp_only_chance(6)<>0 then
    raise exception 'Elite RP-only chance must be small and preserve the easier-tier odds.';
  end if;
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure) into v_definition;
  if strpos(v_definition,'not v_is_boss and random()<public.bf_roguelite_rp_only_chance(v_tier)')=0
    or strpos(v_definition,'v_boost:=case when v_rp_only then v_tier*5 else 0 end;')=0 then
    raise exception 'Encounter generation must offer RP only to non-Boss opponents and scale it by tier.';
  end if;
end
$test$;

rollback;
