begin;

do $test$
declare
  test_user uuid := gen_random_uuid();
  test_deck uuid := gen_random_uuid();
  win_match uuid := gen_random_uuid();
  loss_match uuid := gen_random_uuid();
  draw_match uuid := gen_random_uuid();
  odds_function text;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values(test_user, 'complex-win-card-' || test_user || '@test.invalid', '{"username":"ComplexWinCardQA"}');
  perform set_config('request.jwt.claim.sub', test_user::text, true);
  perform public.initialize_profile();

  insert into public.bf_complex_decks(id, owner_id, name, card_ids)
  values(test_deck, test_user, 'Win reward fixture', array(
    select gen_random_uuid() from generate_series(1, 16)
  ));

  insert into public.bf_complex_matches(id, room_code, host_user_id, host_deck_id, status, guest_is_bot)
  values
    (win_match, 'CW' || upper(substr(replace(win_match::text, '-', ''), 1, 5)), test_user, test_deck, 'complete', true),
    (loss_match, 'CL' || upper(substr(replace(loss_match::text, '-', ''), 1, 5)), test_user, test_deck, 'complete', true),
    (draw_match, 'CD' || upper(substr(replace(draw_match::text, '-', ''), 1, 5)), test_user, test_deck, 'complete', true);

  insert into public.bf_complex_match_rewards(match_id, user_id, outcome)
  values (win_match, test_user, 'win'), (loss_match, test_user, 'loss'), (draw_match, test_user, 'draw');

  assert (select count(*) = 1
    from public.bf_completion_card_drops
    where user_id = test_user and source = 'complex' and source_id = win_match);
  assert not exists (
    select 1 from public.bf_completion_card_drops
    where user_id = test_user and source = 'complex' and source_id in (loss_match, draw_match)
  );
  assert (select status in ('miss', 'pending') and roll between 0 and 99
    from public.bf_completion_card_drops
    where user_id = test_user and source = 'complex' and source_id = win_match);

  perform public.bf_record_completion_drop(test_user, 'complex', win_match);
  assert (select count(*) = 1
    from public.bf_completion_card_drops
    where user_id = test_user and source = 'complex' and source_id = win_match);

  odds_function := pg_get_functiondef('public.bf_reward_odds()'::regprocedure);
  assert odds_function like '%Complex Mode wins also have a separate 5% card roll%';
  raise notice 'PASS: Complex wins receive one idempotent 5%% roll; losses and draws do not.';
end
$test$;

rollback;
