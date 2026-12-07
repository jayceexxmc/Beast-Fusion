\set ON_ERROR_STOP on
begin;
do $test$
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  if not exists(select 1 from public.bf_complex_ability_catalog where id='pronking'
    and description='Jump to a different lane once per turn. Gain +1 Power when it successfully moves.')
    or not exists(select 1 from public.bf_complex_ability_catalog where id='pack_leader'
    and description='Your lane total gains +5 for each occupied slot beyond your side’s original four.')
    or not exists(select 1 from public.bf_complex_ability_catalog where id='synergy_link'
    and description='At the end of each turn, gain +2 Power for each other allied card in this lane sharing at least one element, and lose 2 when one no longer qualifies.')
    or not exists(select 1 from public.bf_complex_ability_catalog where id='predator'
    and description='On reveal, gain +3 Power for each enemy card in this lane with lower Current Power than this card. Gain +3 whenever a lower-Power enemy card is played or moved into this lane.')
    or not exists(select 1 from public.bf_complex_ability_catalog where id='blood_pact'
    and description='Lose a random 1–3 Power to grant +2 Power to every other allied card in this lane.')
    or not exists(select 1 from public.bf_complex_ability_catalog where id='thick_skin'
    and description='Reduce Power damage dealt to allied cards in this lane by 1. The first time this reduces damage each turn, gain a random +1–3 Power.') then
    raise exception 'Pack Leader, Pronking, Synergy Link, Predator, Blood Pact, or Thick Skin descriptions are stale.';
  end if;
end
$test$;
rollback;
