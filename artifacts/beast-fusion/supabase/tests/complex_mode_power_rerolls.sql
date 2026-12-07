begin;

do $test$
declare
  host_id uuid := gen_random_uuid();
  guest_id uuid := gen_random_uuid();
  deck_id uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
  own_card_id text;
  enemy_card_id text;
  own_rolls jsonb;
  own_old_sum integer;
  own_base integer;
  own_current integer;
  rerolls_left integer;
  used integer;
begin
  own_card_id := host_id::text || ':0';
  enemy_card_id := guest_id::text || ':0';
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (host_id, 'complex-reroll-' || host_id || '@test.invalid', '{"username":"PowerRerollPlayer"}'),
    (guest_id, 'complex-reroll-' || guest_id || '@test.invalid', '{"username":"PowerRerollOpponent"}');
  perform set_config('request.jwt.claim.sub', host_id::text, true);
  perform public.initialize_profile();

  insert into public.bf_complex_decks(id, owner_id, name, card_ids)
  values (deck_id, host_id, 'Power reroll test deck', array(
    select gen_random_uuid() from generate_series(1, 16)
  ));

  insert into public.bf_complex_matches(
    id, room_code, host_user_id, host_deck_id, status, guest_is_bot,
    reveal_deadline_at, state
  ) values (
    match_id,
    'RR' || upper(substr(replace(match_id::text, '-', ''), 1, 4)),
    host_id,
    deck_id,
    'planning',
    true,
    clock_timestamp() + interval '10 minutes',
    jsonb_build_object(
      'phase', 'planning',
      'turn', 1,
      'rngSeed', 2,
      'players', jsonb_build_array(
        jsonb_build_object('userId', host_id::text, 'deck', jsonb_build_array(jsonb_build_object(
          'instanceId', own_card_id, 'ownerId', host_id::text, 'powerRolls', '[1,2]'::jsonb,
          'basePower', 5, 'currentPower', 7
        ))),
        jsonb_build_object('userId', guest_id::text, 'deck', jsonb_build_array(jsonb_build_object(
          'instanceId', enemy_card_id, 'ownerId', guest_id::text, 'powerRolls', '[3,4]'::jsonb,
          'basePower', 7, 'currentPower', 7
        )))
      )
    )
  );

  begin
    perform public.bf_complex_match_reroll_power(host_id, match_id, enemy_card_id);
    raise exception 'A player rerolled an opponent card.';
  exception when others then
    if sqlerrm = 'A player rerolled an opponent card.' then raise; end if;
  end;

  select state->'players'->0->'deck'->0->'powerRolls' into own_rolls
  from public.bf_complex_matches where id = match_id;

  for used in 1..7 loop
    select coalesce(sum(value::integer), 0) into own_old_sum
    from jsonb_array_elements_text(own_rolls) roll(value);
    rerolls_left := (public.bf_complex_match_reroll_power(host_id, match_id, own_card_id)->>'remaining')::integer;
    assert rerolls_left = 7 - used;
    select state->'players'->0->'deck'->0->'powerRolls',
      (state->'players'->0->'deck'->0->>'basePower')::integer,
      (state->'players'->0->'deck'->0->>'currentPower')::integer
    into own_rolls, own_base, own_current
    from public.bf_complex_matches where id = match_id;
    assert jsonb_array_length(own_rolls) = 2;
    assert not exists (
      select 1 from jsonb_array_elements_text(own_rolls) roll(value)
      where value::integer < 1 or value::integer > 4
    );
    assert (
      select sum(value::integer) from jsonb_array_elements_text(own_rolls) roll(value)
    ) <> own_old_sum;
    assert own_current - own_base = 2;
    assert own_base = 5 + (
      select sum(value::integer) - 3 from jsonb_array_elements_text(own_rolls) roll(value)
    );
  end loop;

  begin
    perform public.bf_complex_match_reroll_power(host_id, match_id, own_card_id);
    raise exception 'An eighth Power reroll was accepted.';
  exception when others then
    if sqlerrm = 'An eighth Power reroll was accepted.' then raise; end if;
  end;

  update public.bf_complex_matches set host_reveal_ready = true where id = match_id;
  begin
    perform public.bf_complex_match_reroll_power(host_id, match_id, own_card_id);
    raise exception 'Power was rerolled after the player finished revealing.';
  exception when others then
    if sqlerrm = 'Power was rerolled after the player finished revealing.' then raise; end if;
  end;

  raise notice 'PASS: seven server-side D4 rerolls are limited to the player’s cards and opening reveal.';
end
$test$;

rollback;
