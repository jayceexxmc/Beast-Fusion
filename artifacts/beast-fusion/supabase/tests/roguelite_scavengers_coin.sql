\set ON_ERROR_STOP on
begin;
do $test$
declare
  settle_definition text;
  summary_definition text;
  relic_description text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into settle_definition;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure)
    into summary_definition;
  select description into relic_description
    from public.bf_complex_roguelite_relics where id='scavengers_coin';

  if strpos(settle_definition,'battle_rp_before_scavengers<=15')=0
    or strpos(settle_definition,'scavengers-coin:')=0
    or strpos(settle_definition,'card->>''ownerId''=''00000000-0000-4000-8000-000000000001''')>0
    or strpos(summary_definition,'scavengers-coin:')=0
    or relic_description is distinct from 'Gain 5 RP if you gained 15 or less RP from a battle.' then
    raise exception 'Scavenger''s Coin does not award +5 RP at the 15-RP threshold.';
  end if;
end
$test$;
rollback;
