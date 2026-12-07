\set ON_ERROR_STOP on
begin;
do $test$
declare
  test_user_id uuid := gen_random_uuid();
  other_test_user_id uuid := gen_random_uuid();
  individual_id uuid := gen_random_uuid();
  unclaimed_gift_id uuid := gen_random_uuid();
  decathlon_id uuid := gen_random_uuid();
  pit_id uuid := gen_random_uuid();
  care_level_id uuid := gen_random_uuid();
  exploration_id uuid := gen_random_uuid();
  regular_id uuid := gen_random_uuid();
  weekly_prize_id uuid := gen_random_uuid();
  weekly_results_id uuid := gen_random_uuid();
  weekly_consolation_id uuid := gen_random_uuid();
  youknow_weekly_id uuid := gen_random_uuid();
  raffle_id uuid := gen_random_uuid();
  monthly_id uuid := gen_random_uuid();
  community_goal_id uuid := gen_random_uuid();
  deleted_count integer;
  denied boolean;
begin
  insert into auth.users(id, email, raw_user_meta_data) values
    (test_user_id, test_user_id::text || '@inbox-delete.test', '{"username":"InboxDeleteQA"}'),
    (other_test_user_id, other_test_user_id::text || '@inbox-delete.test', '{"username":"InboxDeleteOther"}');

  insert into public.bf_inbox_messages(id, request_id, title, body, audience, sender_name, gifts, request_payload)
  values
    (individual_id, gen_random_uuid(), 'Private copy', '', 'player', 'System', '[]', '{"kind":"ordinary"}'),
    (unclaimed_gift_id, gen_random_uuid(), 'Unclaimed reward', '', 'player', 'System', '[{"kind":"coins","quantity":25}]', '{"kind":"ordinary"}'),
    (decathlon_id, gen_random_uuid(), 'Decathlon result', '', 'player', 'System', '[]', '{"kind":"care_decathlon_results"}'),
    (pit_id, gen_random_uuid(), 'Gladiator result', '', 'player', 'System', '[]', '{"kind":"gladiator_pit_result"}'),
    (care_level_id, gen_random_uuid(), 'Care Den level-up ready', '', 'player', 'System', '[]', '{"care_level_ready":true}'),
    (exploration_id, gen_random_uuid(), 'Care Den exploration', '', 'player', 'System', '[]', '{"kind":"care_exploration_return"}'),
    (regular_id, gen_random_uuid(), 'Regular message', '', 'player', 'System', '[]', '{"kind":"ordinary"}'),
    (weekly_prize_id, gen_random_uuid(), 'Blackjack weekly prize', '', 'player', 'System', '[{"kind":"coins","quantity":100}]', '{"source":"minigame_weekly","game":"blackjack"}'),
    (weekly_results_id, gen_random_uuid(), 'Beast Peggle weekly results', '', 'all', 'Weekly Leaderboard', '[]', '{"source":"weekly_leaderboard_results","game":"beast-peggle"}'),
    (weekly_consolation_id, gen_random_uuid(), 'Beast Peggle weekly consolation', '', 'player', 'Beast Peggle Weekly', '[{"kind":"coins","quantity":2000}]', '{"source":"weekly_minigame_consolation","game":"beast-peggle"}'),
    (youknow_weekly_id, gen_random_uuid(), 'YouKnow weekly prize', '', 'player', 'YouKnow Weekly', '[{"kind":"coins","quantity":200}]', '{"source":"youknow_weekly","game":"youknow"}'),
    (raffle_id, gen_random_uuid(), 'You won the weekly raffle!', '', 'player', 'System', '[]', '{"kind":"weekly_raffle_winner"}'),
    (monthly_id, gen_random_uuid(), 'Monthly minigame league reward', '', 'player', 'System', '[]', '{"source":"monthly_minigame_league"}'),
    (community_goal_id, gen_random_uuid(), 'Weekly community goal complete', '', 'player', 'System', '[]', '{"source":"community_weekly_goal"}');

  insert into public.bf_inbox_recipients(user_id, message_id)
  values
    (test_user_id, individual_id), (other_test_user_id, individual_id),
    (test_user_id, unclaimed_gift_id), (test_user_id, decathlon_id),
    (test_user_id, pit_id), (test_user_id, care_level_id),
    (test_user_id, exploration_id), (test_user_id, regular_id),
    (test_user_id, weekly_prize_id), (test_user_id, weekly_results_id),
    (test_user_id, weekly_consolation_id), (test_user_id, youknow_weekly_id),
    (test_user_id, raffle_id), (test_user_id, monthly_id), (test_user_id, community_goal_id),
    (other_test_user_id, weekly_results_id);

  perform set_config('request.jwt.claim.sub', test_user_id::text, true);
  perform public.bf_inbox_delete(individual_id);
  assert not exists(select 1 from public.bf_inbox_recipients r where r.user_id = test_user_id and r.message_id = individual_id),
    'Individual delete must remove the current player’s copy';
  assert exists(select 1 from public.bf_inbox_recipients r where r.user_id = other_test_user_id and r.message_id = individual_id),
    'Individual delete must not remove another player’s copy';
  perform public.bf_inbox_delete(unclaimed_gift_id);
  assert not exists(select 1 from public.bf_inbox_recipients r where r.user_id = test_user_id and r.message_id = unclaimed_gift_id),
    'A player-confirmed delete must remove access to unclaimed gifts with the message';

  select (public.bf_inbox_delete_minigame_messages()->>'deleted')::integer into deleted_count;
  assert deleted_count = 3, 'Bulk delete must include only the three requested result/level notices';
  assert not exists(select 1 from public.bf_inbox_recipients r where r.user_id = test_user_id and r.message_id in (decathlon_id, pit_id, care_level_id)),
    'Bulk delete must remove the requested minigame notices';
  assert exists(select 1 from public.bf_inbox_recipients r where r.user_id = test_user_id and r.message_id in (exploration_id, regular_id)),
    'Bulk delete must leave exploration and ordinary messages intact';
  select (public.bf_inbox_delete_minigame_weekly_results()->>'deleted')::integer into deleted_count;
  assert deleted_count = 4, 'Weekly bulk delete includes prizes, leaderboard posts, consolation, and YouKnow results';
  assert not exists(select 1 from public.bf_inbox_recipients r where r.user_id = test_user_id
    and r.message_id in (weekly_prize_id, weekly_results_id, weekly_consolation_id, youknow_weekly_id)),
    'Weekly bulk delete removes all weekly minigame result message categories';
  assert exists(select 1 from public.bf_inbox_recipients r where r.user_id = test_user_id
    and r.message_id in (raffle_id, monthly_id, community_goal_id)),
    'Weekly bulk delete preserves raffle, monthly league, and community-goal messages';
  assert exists(select 1 from public.bf_inbox_recipients r where r.user_id = other_test_user_id and r.message_id = individual_id),
    'Bulk delete must be scoped to the current player';
  assert exists(select 1 from public.bf_inbox_recipients r where r.user_id = other_test_user_id and r.message_id = weekly_results_id),
    'Weekly bulk delete preserves another player’s copy of a shared results post';

  perform set_config('request.jwt.claim.sub', other_test_user_id::text, true);
  denied := false;
  begin
    perform public.bf_inbox_delete(unclaimed_gift_id);
  exception when others then
    denied := true;
  end;
  assert denied, 'A player cannot delete a message they do not own';
  assert not has_function_privilege('anon', 'public.bf_inbox_delete(uuid)', 'EXECUTE');
  assert has_function_privilege('authenticated', 'public.bf_inbox_delete(uuid)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.bf_inbox_delete_minigame_messages()', 'EXECUTE');
  assert has_function_privilege('authenticated', 'public.bf_inbox_delete_minigame_messages()', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.bf_inbox_delete_minigame_weekly_results()', 'EXECUTE');
  assert has_function_privilege('authenticated', 'public.bf_inbox_delete_minigame_weekly_results()', 'EXECUTE');
  raise notice 'PASS: weekly Inbox deletion removes every minigame result category without touching unrelated weekly messages.';
end
$test$;
rollback;
