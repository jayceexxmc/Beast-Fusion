\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this test creates fixtures inside a transaction and rolls them back.'
\quit 3
\endif
begin;
set local statement_timeout='8s';

do $test$
declare
  uid uuid:=gen_random_uuid();
  state_first jsonb;
  state_second jsonb;
  daily_quest text;
  first_receipt jsonb;
  retry_receipt jsonb;
  xp_after_first bigint;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,'quest-timeout-resilience-'||uid||'@test.invalid',jsonb_build_object('username','QuestTimeoutQA'));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();

  state_first:=public.bf_quest_state();
  state_second:=public.bf_quest_state();
  assert state_first=state_second,
    'Repeated quest-board reads return stable data without changing assignments';
  assert (select count(*)=3 from public.bf_quest_assignments
    where user_id=uid and period='daily' and period_start=(clock_timestamp() at time zone 'America/New_York')::date),
    'The board still assigns exactly three daily quests';
  assert (select count(*)=1 from public.bf_quest_assignments
    where user_id=uid and period='weekly'
      and period_start=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date),
    'The board still assigns exactly one weekly quest';

  select quest_id into daily_quest
  from public.bf_quest_assignments
  where user_id=uid and period='daily'
    and period_start=(clock_timestamp() at time zone 'America/New_York')::date
  order by quest_id limit 1;
  update public.bf_quest_definitions
  set progress_kind='minigame_any',dimension=null,target=1,
      reward_coins=7,reward_xp=11,reward_mythic_plus=0,reward_random_crates=0,reward_fusion_cells=0
  where quest_id=daily_quest and period='daily';
  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
  values(uid,'chess','easy',gen_random_uuid(),'win',clock_timestamp());

  first_receipt:=public.bf_quest_claim(daily_quest,'daily');
  select total_xp into xp_after_first from public.profiles where id=uid;
  retry_receipt:=public.bf_quest_claim(daily_quest,'daily');
  assert retry_receipt=first_receipt,
    'Retrying a completed daily claim returns the saved receipt';
  assert (select count(*)=1 from public.bf_quest_claims
    where user_id=uid and period='daily' and quest_id=daily_quest),
    'Retrying a daily claim does not create another claim';
  assert (select total_xp=xp_after_first from public.profiles where id=uid),
    'Retrying a daily claim does not grant account XP twice';

  assert position('quest-daily-board:' in pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure))=0,
    'Different daily claims are not serialized on one user-wide advisory lock';
  assert position('for update' in pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure))>0,
    'Daily claims lock only their assigned quest row';
  assert position('for update' in pg_get_functiondef('public.bf_quest_reroll_daily(text)'::regprocedure))>0,
    'A reroll locks its assigned quest row before checking claim status';
  assert position('current_regular as materialized' in pg_get_functiondef('public.bf_quest_state()'::regprocedure))>0,
    'Regular quest progress is materialized once for progress and completion';
  perform set_config('test.quest_timeout_user',uid::text,true);
  perform set_config('test.quest_timeout_daily_id',daily_quest,true);
  perform set_config('test.quest_timeout_receipt',first_receipt::text,true);
end
$test$;

set local role authenticated;

do $authenticated_retry$
declare
  state_first jsonb;
  state_second jsonb;
  retry_receipt jsonb;
begin
  perform set_config('request.jwt.claim.sub',current_setting('test.quest_timeout_user'),true);
  state_first:=public.bf_quest_state();
  state_second:=public.bf_quest_state();
  assert state_first=state_second,
    'Authenticated quest-board reads return the same data on retry';
  retry_receipt:=public.bf_quest_claim(
    current_setting('test.quest_timeout_daily_id'),'daily'
  );
  assert retry_receipt=current_setting('test.quest_timeout_receipt')::jsonb,
    'Authenticated claim retries receive the original reward receipt';
end
$authenticated_retry$;

reset role;
rollback;
