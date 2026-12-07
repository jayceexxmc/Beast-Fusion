\set ON_ERROR_STOP on
begin;
do $test$
declare
  shop_definition text;
  action_definition text;
  settle_definition text;
  summary_definition text;
  lucky_description text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into shop_definition;
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into action_definition;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into settle_definition;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure)
    into summary_definition;
  select description into lucky_description
    from public.bf_complex_roguelite_relics where id='lucky_purse';

  if position('picked.id in (''lucky_purse'',''protective_shell'') then 90' in shop_definition)=0
    or position('relic:lucky_purse:' in action_definition)>0
    or position('1+floor(random()*3)::integer' in settle_definition)=0
    or regexp_count(settle_definition,'lucky-purse:')<3
    or position('lucky-purse:' in summary_definition)=0
    or lucky_description is distinct from 'Gain 1–3 bonus RP after every match.' then
    raise exception 'Lucky Purse must grant randomized RP after matches and both relics must cost 90 RP.';
  end if;
end
$test$;
rollback;
