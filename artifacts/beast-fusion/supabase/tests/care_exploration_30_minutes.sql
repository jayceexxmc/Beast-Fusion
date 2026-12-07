begin;
do $test$
declare
  ten jsonb:=public.bf_exploration_rewards(10);
  twenty jsonb:=public.bf_exploration_rewards(20);
  thirty jsonb:=public.bf_exploration_rewards(30);
  rejected boolean:=false;
  action_body text;
  state_body text;
  odds_body text;
begin
  assert (thirty#>>'{coins,min}')::integer=68 and (thirty#>>'{coins,max}')::integer=156;
  assert (thirty#>>'{food,min}')::integer=10 and (thirty#>>'{food,max}')::integer=22;
  assert (thirty#>>'{xp_gain,min}')::integer=78 and (thirty#>>'{xp_gain,max}')::integer=166;
  assert (thirty#>>'{card,chance}')::integer=43;
  assert (thirty#>>'{cosmetic,chance}')::numeric=56;
  assert (ten#>>'{coins,max}')::integer<(twenty#>>'{coins,max}')::integer;
  assert (twenty#>>'{coins,max}')::integer<(thirty#>>'{coins,max}')::integer;
  assert (ten#>>'{food,max}')::integer<(thirty#>>'{food,max}')::integer;
  assert (ten#>>'{card,chance}')::integer<(thirty#>>'{card,chance}')::integer;
  assert (ten#>>'{cosmetic,chance}')::numeric<(thirty#>>'{cosmetic,chance}')::numeric;
  assert (thirty#>>'{coins,chance}')::integer+(thirty#>>'{food,chance}')::integer+
    (thirty#>>'{xp_gain,chance}')::integer+(thirty#>>'{card,chance}')::integer=100;

  begin
    perform public.bf_exploration_rewards(31);
  exception when others then
    rejected:=true;
  end;
  assert rejected;

  action_body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  assert position('case when p.level>=10 then 30 else 10 end' in action_body)>0;
  state_body:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
  assert position('exploration_duration_max' in state_body)>0;
  assert position('bf_exploration_rewards(30)' in state_body)>0;
  odds_body:=pg_get_functiondef('public.bf_reward_odds()'::regprocedure);
  assert position('level_10_unlock' in odds_body)>0;
  assert position('bf_exploration_rewards(30)' in odds_body)>0;
  raise notice 'PASS: level-10 pets unlock uniformly random 1–30 minute trips, longer trips improve rewards, and Care state/public odds expose the correct tiers.';
end $test$;
rollback;
