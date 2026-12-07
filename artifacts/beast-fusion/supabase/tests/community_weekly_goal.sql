begin;
select set_config('bf.golden_roll_suppressed','on',true);

insert into auth.users(id, email, raw_user_meta_data) values
  ('31000000-0000-0000-0000-000000000001', 'community-goal-admin@game.test', '{"username":"CommunityGoalAdmin"}'),
  ('31000000-0000-0000-0000-000000000002', 'community-goal-player-one@game.test', '{"username":"CommunityGoalPlayerOne"}'),
  ('31000000-0000-0000-0000-000000000003', 'community-goal-player-two@game.test', '{"username":"CommunityGoalPlayerTwo"}')
on conflict (id) do nothing;
insert into public.bf_admin_users(user_id)
values ('31000000-0000-0000-0000-000000000001')
on conflict do nothing;

do $test$
declare
  admin_id uuid := '31000000-0000-0000-0000-000000000001';
  player_one uuid := '31000000-0000-0000-0000-000000000002';
  player_two uuid := '31000000-0000-0000-0000-000000000003';
  animal_id uuid := '31000000-0000-0000-0000-000000000011';
  community_trophy_id uuid := '31000000-0000-0000-0000-000000000013';
  reward_variant_id uuid;
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  future_week date;
  future_trophy_week date;
  baseline bigint;
  target_value bigint;
  variant_json jsonb;
  state_json jsonb;
  result jsonb;
  card_message_id uuid;
  future_message uuid;
  trophy_message_id uuid;
  recipient_total integer;
  metric_name text;
  battle_room_id uuid := '31000000-0000-0000-0000-000000000041';
  battle_match_id uuid := '31000000-0000-0000-0000-000000000042';
  battle_deck jsonb;
  rejected boolean;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  insert into public.bf_animal_catalog(id, name, element, power, rarity, species, art_seed)
  values (animal_id, 'Community Goal Exclusive Card', 'Earth', 4, 'rare', 'Community Goal Exclusive Card', 310)
  on conflict (id) do nothing;
  insert into public.bf_shared_defaults(identity, exclusive)
  values ('animal:' || animal_id::text, true)
  on conflict (identity) do update set exclusive = true;

  variant_json := public.bf_admin_variant('create', jsonb_build_object(
    'parent_identity', 'animal:' || animal_id::text,
    'label', 'Community Goal Exclusive Variant',
    'active', true,
    'exclusive', true,
    'request_id', '31000000-0000-0000-0000-000000000021'
  ));
  reward_variant_id := (variant_json->>'id')::uuid;
  assert reward_variant_id is not null;

  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true,
    'title', 'Community variant preview',
    'description', '',
    'metric', 'cards_collected',
    'target', 1000000000000,
    'reward_kind', 'variant',
    'reward_key', reward_variant_id,
    'reward_name', ''
  ));
  state_json := public.bf_community_weekly_goal_state();
  assert state_json->'reward_preview'->>'variant_id' = reward_variant_id::text,
    'The public weekly-goal state supplies the exclusive variant as a renderable card.';
  assert state_json->'reward_preview'->>'name' = 'Community Goal Exclusive Card · Community Goal Exclusive Variant',
    'Variant card previews include both the parent card name and its variant name.';

  insert into public.bf_trophy_catalog(id, name, image_path, active)
  values (community_trophy_id, 'Community Goal Trophy', 'catalog/community-goal-test.png', true)
  on conflict (id) do update set
    name = excluded.name,
    image_path = excluded.image_path,
    active = true;
  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true,
    'title', 'Community trophy preview',
    'description', '',
    'metric', 'cards_collected',
    'target', 1000000000000,
    'reward_kind', 'trophy',
    'reward_key', community_trophy_id,
    'reward_name', ''
  ));
  state_json := public.bf_community_weekly_goal_state();
  assert state_json->>'reward_kind' = 'trophy'
    and state_json->'reward_preview'->>'kind' = 'trophy'
    and state_json->'reward_preview'->>'name' = 'Community Goal Trophy'
    and state_json->'reward_preview'->>'image_path' = 'catalog/community-goal-test.png',
    'The public weekly-goal state previews the selected trophy and its art path.';

  foreach metric_name in array array[
    'coins_spent',
    'minigames_played',
    'battles_played',
    'fusions_created',
    'crates_opened'
  ] loop
    result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
      'active', true,
      'title', 'Community activity check',
      'description', '',
      'metric', metric_name,
      'target', 1000000000000,
      'reward_kind', 'card',
      'reward_key', animal_id,
      'reward_name', 'ignored by server'
    ));
    assert result->'current_week'->>'metric' = metric_name,
      'Each activity type is accepted by the admin goal settings.';
  end loop;

  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true, 'title', 'Coins spent activity check', 'description', '',
    'metric', 'coins_spent', 'target', 1000000000000,
    'reward_kind', 'card', 'reward_key', animal_id, 'reward_name', ''
  ));
  baseline := public.bf_community_weekly_goal_progress('coins_spent', week_value);
  insert into public.bf_wallets(user_id, balance)
  values (player_one, 100)
  on conflict (user_id) do update set balance = greatest(public.bf_wallets.balance, 100);
  update public.bf_wallets set balance = balance - 10 where user_id = player_one;
  assert exists (
    select 1 from public.bf_quest_events
    where user_id = player_one and event_kind = 'coins_spent' and dimension = 'wallet' and amount = 10
  ), 'Wallet coin decreases are recorded as spending.';
  assert public.bf_community_weekly_goal_progress('coins_spent', week_value) = baseline + 10,
    'Coin spending contributes to the shared weekly total.';

  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true, 'title', 'Minigame activity check', 'description', '',
    'metric', 'minigames_played', 'target', 1000000000000,
    'reward_kind', 'card', 'reward_key', animal_id, 'reward_name', ''
  ));
  baseline := public.bf_community_weekly_goal_progress('minigames_played', week_value);
  insert into public.bf_minigame_records(user_id, game, mode, match_id, outcome, completed_at, difficulty)
  values (player_one, 'connect_four', 'normal', '31000000-0000-0000-0000-000000000031', 'loss', clock_timestamp(), 'normal');
  assert exists (
    select 1 from public.bf_quest_events
    where user_id = player_one and event_kind = 'minigames_played'
      and event_key = 'minigame-played:connect_four:31000000-0000-0000-0000-000000000031'
  ), 'Completed minigame records count whether the player wins or loses.';
  assert public.bf_community_weekly_goal_progress('minigames_played', week_value) = baseline + 1,
    'Completed minigames contribute to the shared weekly total.';

  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true, 'title', 'Battle activity check', 'description', '',
    'metric', 'battles_played', 'target', 1000000000000,
    'reward_kind', 'card', 'reward_key', animal_id, 'reward_name', ''
  ));
  baseline := public.bf_community_weekly_goal_progress('battles_played', week_value);
  select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'element', 'Earth', 'power', n))
    into battle_deck from generate_series(1, 12) n;
  insert into public.bf_rooms(
    id, kind, mode, host_id, difficulty, status, wait_seconds, turn_seconds,
    grace_seconds, schedule, fill_at
  ) values (
    battle_room_id, 'private', '1v1', player_one, 'normal', 'completed',
    10, 30, 30, '[]'::jsonb, clock_timestamp()
  );
  insert into public.bf_seats(room_id, seat, user_id, username, is_bot, team, deck) values
    (battle_room_id, 0, player_one, 'Community Goal Player One', false, 0, battle_deck),
    (battle_room_id, 1, player_two, 'Community Goal Player Two', false, 1, battle_deck);
  insert into public.bf_matches(id, room_id, turn, state, deadline, scores, completed_at)
  values (battle_match_id, battle_room_id, 6, 'completed', clock_timestamp(), array[0, 1], clock_timestamp());
  insert into public.bf_rewards(match_id, user_id, xp, outcome, level_before, level_after)
  values (battle_match_id, player_one, 40, 'loss', 1, 1);
  assert exists (
    select 1 from public.bf_quest_events
    where user_id = player_one and event_kind = 'battles_played'
      and event_key = 'battle-played:31000000-0000-0000-0000-000000000042'
  ), 'Completed battle rewards create one battle-played event.';
  assert public.bf_community_weekly_goal_progress('battles_played', week_value) = baseline + 1,
    'Completed battles contribute to the shared weekly total.';

  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values
    (player_one, 'community-goal-fusion-activity-test', 'fusions_created', 'fusion_lab', 1, clock_timestamp()),
    (player_two, 'community-goal-crate-activity-test', 'crates_opened', 'wild', 2, clock_timestamp());

  baseline := public.bf_community_weekly_goal_progress('cards_collected', week_value);
  target_value := baseline + 10;
  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true,
    'title', 'Community card collection',
    'description', 'Collect card copies together.',
    'metric', 'cards_collected',
    'target', target_value,
    'reward_kind', 'card',
    'reward_key', animal_id,
    'reward_name', 'ignored by server'
  ));
  assert result->'current_week'->>'title' = 'Community card collection';

  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values
    (player_one, 'community-goal-card-one', 'cards_collected', 'Animal', 4, clock_timestamp()),
    (player_two, 'community-goal-card-two', 'cards_collected', 'Animal', 6, clock_timestamp());

  select inbox_message_id into card_message_id
  from public.bf_community_weekly_goal_runs where week_start = week_value;
  assert card_message_id is not null;
  assert (select completed_at is not null and progress >= target
    from public.bf_community_weekly_goal_runs where week_start = week_value);
  select count(*) into recipient_total from public.bf_inbox_recipients r where r.message_id = card_message_id;
  assert recipient_total = (select count(*) from public.profiles);
  assert (select gifts->0->>'kind' = 'card' and gifts->0->>'key' = animal_id::text
    from public.bf_inbox_messages where id = card_message_id);

  perform set_config('request.jwt.claim.sub', player_one::text, true);
  perform public.bf_inbox_claim(card_message_id);
  assert exists (
    select 1 from public.cards
    where owner_id = player_one and source_catalog_id = animal_id and copies >= 1
  );
  state_json := public.bf_community_weekly_goal_state();
  assert (state_json->>'reward_claimed')::boolean;
  assert state_json->'reward_preview'->>'id' = animal_id::text,
    'The public weekly-goal state supplies the exclusive card as a renderable card.';

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true,
    'title', 'Community variant collection',
    'description', 'Collect card copies together.',
    'metric', 'cards_collected',
    'target', 1,
    'reward_kind', 'variant',
    'reward_key', reward_variant_id,
    'reward_name', 'ignored by server'
  ));
  assert (result->'current_week'->>'completed_at') is not null,
    'A completed week keeps its original reward when the next goal is configured.';

  future_week := week_value + 7;
  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values (
    player_one,
    'community-goal-next-week',
    'cards_collected',
    'Animal',
    1,
    ((future_week + 1)::timestamp at time zone 'America/New_York') + interval '12 hours'
  );
  select inbox_message_id into future_message
  from public.bf_community_weekly_goal_runs where week_start = future_week;
  assert future_message is not null;
  assert (select gifts->0->>'kind' = 'variant' and gifts->0->>'key' = reward_variant_id::text
    from public.bf_inbox_messages where id = future_message);

  perform set_config('request.jwt.claim.sub', player_two::text, true);
  perform public.bf_inbox_claim(future_message);
  assert exists (
    select 1 from public.bf_variant_ownership
    where user_id = player_two and public.bf_variant_ownership.variant_id = reward_variant_id
  );

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values (
    player_two,
    'community-goal-next-week-extra',
    'cards_collected',
    'Animal',
    1,
    ((future_week + 2)::timestamp at time zone 'America/New_York') + interval '12 hours'
  );
  assert (select count(*) = 1 from public.bf_inbox_messages
    where request_payload->>'source' = 'community_weekly_goal'
      and request_payload->>'week_start' = future_week::text);

  result := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'active', true,
    'title', 'Community trophy award',
    'description', '',
    'metric', 'cards_collected',
    'target', 1,
    'reward_kind', 'trophy',
    'reward_key', community_trophy_id,
    'reward_name', 'ignored by server'
  ));
  future_trophy_week := week_value + 14;
  insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
  values (
    player_one,
    'community-goal-future-trophy',
    'cards_collected',
    'Animal',
    1,
    ((future_trophy_week + 1)::timestamp at time zone 'America/New_York') + interval '12 hours'
  );
  select inbox_message_id into trophy_message_id
  from public.bf_community_weekly_goal_runs where week_start = future_trophy_week;
  assert trophy_message_id is not null;
  assert (select gifts->0->>'kind' = 'trophy' and gifts->0->>'key' = community_trophy_id::text
    from public.bf_inbox_messages where id = trophy_message_id),
    'A completed future community goal sends its selected trophy as a claimable gift.';
  perform set_config('request.jwt.claim.sub', player_two::text, true);
  perform public.bf_inbox_claim(trophy_message_id);
  assert exists (
    select 1 from public.bf_player_trophies
    where user_id = player_two and public.bf_player_trophies.trophy_id = community_trophy_id and quantity >= 1
  ), 'Claiming a community trophy reward adds the trophy to the player collection.';

  perform set_config('request.jwt.claim.sub', player_one::text, true);
  rejected := false;
  begin
    perform public.bf_admin_community_weekly_goal_save(jsonb_build_object(
      'active', true, 'title', 'Not an admin', 'description', '', 'metric', 'coins_gained',
      'target', 1, 'reward_kind', 'card', 'reward_key', animal_id, 'reward_name', ''
    ));
  exception when others then
    rejected := sqlerrm ilike '%administrator access required%';
  end;
  assert rejected, 'Only admins can change the shared goal.';

  raise notice 'PASS: shared weekly progress counts players together, snapshots exclusive card, variant, and trophy prizes, sends claimable rewards to every profile, and preserves completed weeks.';
end
$test$;

rollback;
