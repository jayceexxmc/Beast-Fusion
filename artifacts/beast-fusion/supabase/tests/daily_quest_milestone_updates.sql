\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this test creates fixtures inside a transaction and rolls them back.'
\quit 3
\endif
begin;

do $$
declare
  uid uuid:=gen_random_uuid();
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  day_start timestamptz:=today::timestamp at time zone 'America/New_York';
  day_end timestamptz:=(today+1)::timestamp at time zone 'America/New_York';
  state_value jsonb;
  old_quest text;
  reroll_result jsonb;
  repeat_result jsonb;
  quest_row record;
  claim_result jsonb;
  daily_bonus_count integer:=0;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,'daily-quest-update-'||uid||'@test.invalid',jsonb_build_object('username','QuestQA'));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();

  state_value:=public.bf_quest_state();
  assert (select count(*)=3 from jsonb_array_elements(state_value) q(item) where q.item->>'period'='daily'),
    'The board starts with exactly three daily quests';
  select a.quest_id into old_quest
  from public.bf_quest_assignments a
  join public.bf_quest_definitions d on d.quest_id=a.quest_id
  where a.user_id=uid and a.period='daily' and a.period_start=today
    and public.bf_quest_progress(uid,d.progress_kind,d.dimension,day_start,day_end)<d.target
  order by a.quest_id
  limit 1;
  assert old_quest is not null,'At least one daily assignment should be unfinished and changeable';

  reroll_result:=public.bf_quest_reroll_daily(old_quest);
  assert (reroll_result->>'changed')::boolean,
    'A player can replace one unfinished daily quest';
  assert (select count(*)=3 from public.bf_quest_assignments
    where user_id=uid and period='daily' and period_start=today),
    'Changing a daily quest keeps the board at three assignments';
  assert not exists(select 1 from public.bf_quest_assignments
    where user_id=uid and period='daily' and period_start=today and quest_id=old_quest),
    'The replaced quest stays off the board after refresh';
  assert not public.bf_quest_daily_change_available(),
    'The daily change is limited to one use per Eastern game day';
  repeat_result:=public.bf_quest_reroll_daily(old_quest);
  assert not (repeat_result->>'changed')::boolean,
    'Retrying a used daily change cannot replace another quest';

  update public.bf_quest_definitions
    set progress_kind='minigame_any',dimension=null,target=1,
        reward_coins=1,reward_xp=1,reward_mythic_plus=0,reward_random_crates=0,reward_fusion_cells=0
  where quest_id in (
    select quest_id from public.bf_quest_assignments
    where user_id=uid and period='daily' and period_start=today
  );
  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
    values(uid,'test:any-minigame-win','minigame_win','chess:easy',1,clock_timestamp());
  assert public.bf_quest_progress(uid,'minigame_any',null,day_start,day_end)=1,
    'Any-minigame quests count a completed minigame win';

  for quest_row in
    select quest_id from public.bf_quest_assignments
    where user_id=uid and period='daily' and period_start=today
    order by quest_id
  loop
    claim_result:=public.bf_quest_claim(quest_row.quest_id,'daily');
    daily_bonus_count:=daily_bonus_count+coalesce((claim_result->>'daily_completion_fusion_cell')::integer,0);
  end loop;
  assert daily_bonus_count=1,
    'Claiming all three daily quests awards one Fusion Cell exactly once';
  assert (select fusion_cells=1 from public.bf_care_wallets where user_id=uid),
    'The daily completion Fusion Cell is delivered to the player';

  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
    values(uid,'test:lifetime-cards','cards_collected','Animal',150,clock_timestamp());
  state_value:=public.bf_quest_state();
  assert exists(
    select 1 from jsonb_array_elements(state_value) q(item)
    where q.item->>'id'='cards_collected'
      and (q.item->'rewards'->>'coins')::integer=500
      and (q.item->'rewards'->>'accountXp')::integer=500
      and (q.item->'rewards'->>'fusionCells')::integer=0
  ),'Lifelong milestones show 500 coins and XP, with a Fusion Cell only every third milestone';

  claim_result:=public.bf_quest_claim('cards_collected','lifetime');
  assert (claim_result->>'coins')::integer=500 and (claim_result->>'account_xp')::integer=500
    and (claim_result->>'fusion_cells')::integer=0,'The first milestone uses the reduced reward';
  claim_result:=public.bf_quest_claim('cards_collected','lifetime');
  assert (claim_result->>'fusion_cells')::integer=0,'The second milestone does not award a Fusion Cell';
  claim_result:=public.bf_quest_claim('cards_collected','lifetime');
  assert (claim_result->>'fusion_cells')::integer=1,'The third milestone awards a Fusion Cell';
  assert (
    select count(*)=4
    from jsonb_array_elements(public.bf_quest_state()) q(item)
    where q.item->>'id' in (
      'gladiator_correct_guesses','gladiator_incorrect_guesses',
      'animal_quiz_correct_answers','bible_trivia_correct_answers'
    )
  ),'Gladiator Pit and quiz-answer milestones are present on the Lifelong board';
end $$;

rollback;
