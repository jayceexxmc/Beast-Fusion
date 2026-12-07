begin;

create or replace function public.bf_complex_match_reroll_power(
  p_user uuid,
  p_match uuid,
  p_instance_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_state jsonb;
  v_player jsonb;
  v_player_ordinal bigint;
  v_player_index integer;
  v_card jsonb;
  v_card_ordinal bigint;
  v_card_index integer;
  v_rolls jsonb;
  v_roll_count integer;
  v_old_sum integer;
  v_new_sum integer := 0;
  v_delta integer;
  v_seed bigint;
  v_roll integer;
  v_roll_index integer;
  v_used integer;
  v_found_card boolean := false;
begin
  if p_user is null or p_match is null or p_instance_id is null or length(trim(p_instance_id)) = 0 then
    raise exception 'Choose one of your cards to reroll.';
  end if;

  select * into v_match
  from public.bf_complex_matches
  where id = p_match
    and (host_user_id = p_user or guest_user_id = p_user)
  for update;
  if not found then raise exception 'Complex Mode match not found.'; end if;
  if v_match.status <> 'planning'
    or v_match.reveal_deadline_at is null
    or v_match.reveal_deadline_at <= clock_timestamp()
    or v_match.state is null
    or coalesce((v_match.state->>'turn')::integer, 0) <> 1
    or coalesce(v_match.state->>'phase', '') <> 'planning' then
    raise exception 'Power can only be rerolled during the opening card reveal.';
  end if;
  if (p_user = v_match.host_user_id and v_match.host_reveal_ready)
    or (p_user = v_match.guest_user_id and v_match.guest_reveal_ready) then
    raise exception 'Your card reveal is already complete.';
  end if;

  v_state := v_match.state;
  v_used := coalesce((v_state #>> array['powerRerollsUsedByPlayer', p_user::text])::integer, 0);
  if v_used >= 7 then raise exception 'You have used all 7 Power rerolls for this match.'; end if;
  v_seed := mod(coalesce(nullif(v_state->>'rngSeed', '')::bigint, 1), 4294967296);

  for v_player, v_player_ordinal in
    select value, ordinality
    from jsonb_array_elements(v_state->'players') with ordinality
  loop
    if v_player->>'userId' = p_user::text then
      v_player_index := (v_player_ordinal - 1)::integer;
      for v_card, v_card_ordinal in
        select value, ordinality
        from jsonb_array_elements(coalesce(v_player->'deck', '[]'::jsonb)) with ordinality
      loop
        if v_card->>'instanceId' = p_instance_id and v_card->>'ownerId' = p_user::text then
          v_card_index := (v_card_ordinal - 1)::integer;
          v_found_card := true;
          exit;
        end if;
      end loop;
      exit;
    end if;
  end loop;
  if not v_found_card then raise exception 'That card is not in your match deck.'; end if;

  v_rolls := v_card->'powerRolls';
  if jsonb_typeof(v_rolls) <> 'array' then raise exception 'This card has no Power roll to reroll.'; end if;
  v_roll_count := jsonb_array_length(v_rolls);
  if v_roll_count < 1 or v_roll_count > 6 then raise exception 'This card has an invalid Power roll.'; end if;
  select coalesce(sum(value::integer), 0) into v_old_sum
  from jsonb_array_elements_text(v_rolls);

  v_rolls := '[]'::jsonb;
  for v_roll_index in 1..v_roll_count loop
    v_seed := mod(v_seed * 1664525 + 1013904223, 4294967296);
    v_roll := (v_seed % 4)::integer + 1;
    v_rolls := v_rolls || jsonb_build_array(v_roll);
    v_new_sum := v_new_sum + v_roll;
  end loop;

  v_delta := v_new_sum - v_old_sum;
  v_card := jsonb_set(v_card, '{powerRolls}', v_rolls, true);
  v_card := jsonb_set(v_card, '{basePower}', to_jsonb(coalesce((v_card->>'basePower')::integer, v_old_sum) + v_delta), true);
  v_card := jsonb_set(v_card, '{currentPower}', to_jsonb(coalesce((v_card->>'currentPower')::integer, v_old_sum) + v_delta), true);
  v_state := jsonb_set(v_state, array['players', v_player_index::text, 'deck', v_card_index::text], v_card, true);
  v_state := jsonb_set(v_state, '{rngSeed}', to_jsonb(v_seed), true);
  v_state := jsonb_set(
    v_state,
    '{powerRerollsUsedByPlayer}',
    coalesce(v_state->'powerRerollsUsedByPlayer', '{}'::jsonb),
    true
  );
  v_used := v_used + 1;
  v_state := jsonb_set(
    v_state,
    array['powerRerollsUsedByPlayer', p_user::text],
    to_jsonb(v_used),
    true
  );

  update public.bf_complex_matches
  set state = v_state, version = version + 1, updated_at = clock_timestamp()
  where id = p_match;

  return jsonb_build_object('used', v_used, 'remaining', 7 - v_used);
end;
$$;

revoke all on function public.bf_complex_match_reroll_power(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.bf_complex_match_reroll_power(uuid, uuid, text)
  to service_role;

commit;
