begin;
select set_config('bf.golden_roll_suppressed','on',true);

insert into auth.users(id, email, raw_user_meta_data) values
  ('35300000-0000-0000-0000-000000000001', 'multiple-goal-admin@game.test', '{"username":"MultipleGoalAdmin"}'),
  ('35300000-0000-0000-0000-000000000002', 'multiple-goal-player@game.test', '{"username":"MultipleGoalPlayer"}')
on conflict (id) do nothing;
insert into public.bf_admin_users(user_id)
values ('35300000-0000-0000-0000-000000000001')
on conflict do nothing;

do $test$
declare
  admin_id uuid := '35300000-0000-0000-0000-000000000001';
  player_id uuid := '35300000-0000-0000-0000-000000000002';
  animal_id uuid := '35300000-0000-0000-0000-000000000011';
  second_animal_id uuid := '35300000-0000-0000-0000-000000000012';
  first_goal_id uuid;
  second_goal_id uuid;
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  baseline bigint;
  state_json jsonb;
  inbox_count integer;
  expected_recipients integer;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);

  insert into public.bf_animal_catalog(id, name, element, power, rarity, species, art_seed)
  values
    (animal_id, 'Multiple Goal Reward One', 'Earth', 3, 'common', 'Multiple Goal Reward One', 353),
    (second_animal_id, 'Multiple Goal Reward Two', 'Water', 4, 'rare', 'Multiple Goal Reward Two', 354)
  on conflict (id) do nothing;
  insert into public.bf_shared_defaults(identity, exclusive)
  values ('animal:' || animal_id::text, true), ('animal:' || second_animal_id::text, true)
  on conflict (identity) do update set exclusive = true;

  baseline := public.bf_community_weekly_goal_progress('cards_collected', week_value);
  state_json := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'id', null,
    'active', true,
    'title', 'Multiple goal test one',
    'description', '',
    'metric', 'cards_collected',
    'target', baseline + 2,
    'reward_kind', 'card',
    'reward_key', animal_id,
    'reward_name', ''
  ));
  first_goal_id := (state_json->>'saved_setting_id')::uuid;

  state_json := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'id', null,
    'active', true,
    'title', 'Multiple goal test two',
    'description', '',
    'metric', 'cards_collected',
    'target', baseline + 3,
    'reward_kind', 'card',
    'reward_key', second_animal_id,
    'reward_name', ''
  ));
  second_goal_id := (state_json->>'saved_setting_id')::uuid;
  assert first_goal_id is not null and second_goal_id is not null and first_goal_id <> second_goal_id,
    'Each weekly goal has its own setting identity.';

  assert (
    select count(*) = 2
    from public.bf_community_weekly_goal_runs
    where week_start = week_value and goal_id in (first_goal_id, second_goal_id)
  ), 'Two weekly goals can have separate run rows for the same week.';

  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values (player_id, 'multiple-goal-event-one', 'cards_collected', 'Animal', 1, clock_timestamp());
  assert (
    select count(*) = 2 and min(progress) = baseline + 1 and max(progress) = baseline + 1
    from public.bf_community_weekly_goal_runs
    where week_start = week_value and goal_id in (first_goal_id, second_goal_id)
  ), 'One shared contribution updates both matching active weekly goals.';

  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values (player_id, 'multiple-goal-event-two', 'cards_collected', 'Animal', 1, clock_timestamp());
  assert (
    select completed_at is not null and inbox_message_id is not null
    from public.bf_community_weekly_goal_runs
    where week_start = week_value and goal_id = first_goal_id
  ), 'The goal with the lower target completes independently.';
  assert (
    select completed_at is null and inbox_message_id is null and progress = baseline + 2
    from public.bf_community_weekly_goal_runs
    where week_start = week_value and goal_id = second_goal_id
  ), 'The other goal remains active until its own target is reached.';

  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values (player_id, 'multiple-goal-event-three', 'cards_collected', 'Animal', 1, clock_timestamp());
  assert (
    select completed_at is not null and inbox_message_id is not null
    from public.bf_community_weekly_goal_runs
    where week_start = week_value and goal_id = second_goal_id
  ), 'The second goal completes when its separate target is reached.';

  select count(*) into inbox_count
  from public.bf_inbox_messages
  where request_payload->>'source' = 'community_weekly_goal'
    and request_payload->>'goal_id' in (first_goal_id::text, second_goal_id::text)
    and request_payload->>'week_start' = week_value::text;
  assert inbox_count = 2, 'Each completed goal creates its own claimable Inbox message.';
  select count(*) into expected_recipients from public.profiles;
  assert (
    select bool_and(recipient_count = expected_recipients)
    from public.bf_community_weekly_goal_runs
    where week_start = week_value and goal_id in (first_goal_id, second_goal_id)
  ), 'Each goal reward is sent to every current player.';

  perform set_config('request.jwt.claim.sub', player_id::text, true);
  state_json := public.bf_community_weekly_goal_state();
  assert jsonb_typeof(state_json) = 'array'
    and (select count(*) = 2 from jsonb_array_elements(state_json) g where g->>'goal_id' in (first_goal_id::text, second_goal_id::text)),
    'Players receive an array containing each current active goal and its independent state.';

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  state_json := public.bf_admin_community_weekly_goal_state();
  assert jsonb_typeof(state_json->'settings') = 'array'
    and jsonb_typeof(state_json->'current_week') = 'array'
    and (select count(*) = 2 from jsonb_array_elements(state_json->'settings') s where s->>'id' in (first_goal_id::text, second_goal_id::text))
    and (select count(*) = 2 from jsonb_array_elements(state_json->'current_week') r where r->>'goal_id' in (first_goal_id::text, second_goal_id::text)),
    'The admin can list and manage multiple configured goals and their current-week runs.';

  raise notice 'PASS: multiple community goals track independently, settle independently, and send a separate Inbox reward to every player.';
end
$test$;

rollback;
