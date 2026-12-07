begin;
set local lock_timeout = '5s';

alter table public.bf_mini_seats
  add column if not exists coin_shields_selected integer not null default 0;
alter table public.bf_mini_seats
  drop constraint if exists bf_mini_seats_coin_shields_used_check,
  drop constraint if exists bf_mini_seats_coin_shields_selected_check,
  add constraint bf_mini_seats_coin_shields_used_check
    check (coin_shields_used between 0 and 200),
  add constraint bf_mini_seats_coin_shields_selected_check
    check (coin_shields_selected between 0 and 200);

create or replace function public.bf_coin_shield_protection_for_loss(
  p_loss_amount bigint,
  p_shields integer
) returns integer
language sql immutable parallel safe
set search_path = public, pg_temp
as $function$
  select least(
    greatest(coalesce(p_loss_amount, 0), 0),
    greatest(least(coalesce(p_shields, 0), 200), 0)::bigint * 1000
  )::integer
$function$;
revoke all on function public.bf_coin_shield_protection_for_loss(bigint, integer)
  from public, anon, authenticated;

create or replace function public.bf_coin_shield_consume_many(
  p_user uuid, p_event_key text, p_quantity integer, p_details jsonb default '{}'::jsonb
) returns boolean
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  current_balance integer;
  prior_delta integer;
  existing_count integer := 0;
  i integer;
begin
  if p_user is null or p_event_key is null or length(p_event_key) > 220
     or p_quantity not between 1 and 200 then
    raise exception 'Invalid Coin Shield batch';
  end if;
  for i in 1..p_quantity loop
    select delta into prior_delta
    from public.bf_coin_shield_ledger
    where user_id = p_user and event_key = p_event_key || ':' || i::text;
    if found then
      if prior_delta <> -1 then raise exception 'Coin Shield event key reused'; end if;
      existing_count := existing_count + 1;
    end if;
  end loop;
  if existing_count = p_quantity then return true; end if;
  if existing_count > 0 then raise exception 'Incomplete Coin Shield batch already exists'; end if;

  select balance into current_balance
  from public.bf_coin_shields where user_id = p_user for update;
  if coalesce(current_balance, 0) < p_quantity then return false; end if;
  for i in 1..p_quantity loop
    if not public.bf_coin_shield_consume(
      p_user, p_event_key || ':' || i::text,
      coalesce(p_details, '{}'::jsonb) || jsonb_build_object('shield_number', i, 'shield_count', p_quantity)
    ) then
      raise exception 'Coin Shield balance changed';
    end if;
  end loop;
  return true;
end
$function$;

create or replace function public.bf_coin_shield_refund_many(
  p_user uuid, p_event_key text, p_quantity integer, p_details jsonb default '{}'::jsonb
) returns boolean
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  prior_delta integer;
  existing_count integer := 0;
  i integer;
begin
  if p_user is null or p_event_key is null or length(p_event_key) > 220
     or p_quantity not between 1 and 200 then
    raise exception 'Invalid Coin Shield refund batch';
  end if;
  for i in 1..p_quantity loop
    select delta into prior_delta
    from public.bf_coin_shield_ledger
    where user_id = p_user and event_key = p_event_key || ':' || i::text;
    if found then
      if prior_delta <> 1 then raise exception 'Coin Shield refund key reused'; end if;
      existing_count := existing_count + 1;
    end if;
  end loop;
  if existing_count = p_quantity then return true; end if;
  if existing_count > 0 then raise exception 'Incomplete Coin Shield refund batch already exists'; end if;
  for i in 1..p_quantity loop
    perform public.bf_coin_shield_record(
      p_user, p_event_key || ':' || i::text, 'minigame', 1,
      coalesce(p_details, '{}'::jsonb) || jsonb_build_object('shield_number', i, 'shield_count', p_quantity)
    );
  end loop;
  return true;
end
$function$;
revoke all on function public.bf_coin_shield_consume_many(uuid, text, integer, jsonb)
  from public, anon, authenticated;
revoke all on function public.bf_coin_shield_refund_many(uuid, text, integer, jsonb)
  from public, anon, authenticated;

create or replace function public.bf_mini_reset_shield_consent()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if new.user_id is distinct from old.user_id
     or new.room_id is distinct from old.room_id
     or (old.ready and not new.ready) then
    new.coin_shield_opt_in := false;
    new.coin_shields_selected := 0;
  end if;
  return new;
end
$function$;

create or replace function public.bf_mini_charge_start_shields(p_room uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  game_value text;
  seat_row public.bf_mini_seats;
  required_shields integer;
  charged integer := 0;
begin
  select game into game_value from public.bf_mini_rooms where id = p_room for update;
  if game_value is null then raise exception 'Minigame room not found'; end if;

  for seat_row in
    select * from public.bf_mini_seats
    where room_id = p_room and not is_bot and not forfeited and user_id is not null
      and coin_shield_opt_in and coin_shields_used = 0
    order by user_id for update
  loop
    if game_value not in ('youknow', 'blackjack') then
      raise exception 'Coin Shields are only available for YouKnow and Blackjack';
    end if;
    -- Older clients did not send a count; retain their previous default.
    required_shields := case
      when seat_row.coin_shields_selected > 0 then seat_row.coin_shields_selected
      when game_value = 'blackjack' then greatest(1, ceil(seat_row.bet::numeric / 1000)::integer)
      when game_value = 'youknow' and seat_row.coin_multiplier = 30 then 3
      else 1
    end;
    if not public.bf_coin_shield_consume_many(
      seat_row.user_id, 'mini-start:' || p_room::text || ':' || seat_row.user_id::text,
      required_shields,
      jsonb_build_object('room_id', p_room, 'game', game_value, 'reason', 'game_start')
    ) then
      raise exception 'You need % Coin Shields to start with protection selected', required_shields;
    end if;
    update public.bf_mini_seats
    set coin_shields_used = required_shields,
        coin_shields_selected = required_shields
    where room_id = p_room and seat = seat_row.seat;
    charged := charged + required_shields;
  end loop;
  return charged;
end
$function$;
revoke all on function public.bf_mini_charge_start_shields(uuid) from public, anon, authenticated;

-- Retain the existing Connect Four setup while accepting an exact shield count.
create or replace function public.bf_mini_lobby_before_connect_four_player_order(
  p_action text,
  p_payload jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  rid uuid;
  enabled boolean := false;
  game_value text;
  available integer;
  difficulty_value text;
  seat_row public.bf_mini_seats;
  required_shields integer := 0;
  selected_count integer := 0;
  has_selected_count boolean := false;
  forward_payload jsonb := p_payload;
begin
  if p_action = 'ready' then
    has_selected_count := p_payload ? 'coin_shields_selected';
    if has_selected_count then
      if jsonb_typeof(p_payload->'coin_shields_selected') is distinct from 'number'
         or coalesce(p_payload->>'coin_shields_selected', '') !~ '^(0|[1-9][0-9]*)$' then
        raise exception 'Choose a valid number of Coin Shields';
      end if;
      selected_count := (p_payload->>'coin_shields_selected')::integer;
      if selected_count not between 0 and 200 then
        raise exception 'Choose between 0 and 200 Coin Shields';
      end if;
      enabled := selected_count > 0;
      forward_payload := jsonb_set(p_payload, '{use_coin_shield}', to_jsonb(enabled), true);
    else
      enabled := coalesce((p_payload->>'use_coin_shield')::boolean, false);
    end if;
  end if;

  if p_action in ('create', 'create_public') then
    if p_payload->>'game' = 'connect_four' then
      difficulty_value := coalesce(nullif(p_payload->>'connect_four_difficulty', ''), 'normal');
      if difficulty_value not in ('easy', 'normal', 'hard') then
        raise exception 'Choose Easy, Normal or Hard difficulty';
      end if;
    elsif p_payload ? 'connect_four_difficulty' then
      raise exception 'Connect Four difficulty is only available for Connect Four rooms';
    end if;
  end if;

  rid := public.bf_mini_lobby_before_shield_opt_in(p_action, forward_payload);

  if difficulty_value is not null then
    update public.bf_mini_rooms
    set connect_four_difficulty = difficulty_value
    where id = rid and game = 'connect_four' and status = 'waiting';
  end if;

  if p_action = 'ready' then
    select game into game_value from public.bf_mini_rooms where id = rid;
    select * into seat_row from public.bf_mini_seats
    where room_id = rid and user_id = auth.uid() and not is_bot and not forfeited;
    if not found then raise exception 'Room membership required'; end if;

    if not has_selected_count and enabled then
      -- Compatibility for older clients that still send a boolean opt-in.
      required_shields := case
        when game_value = 'blackjack' then greatest(1, ceil(seat_row.bet::numeric / 1000)::integer)
        when game_value = 'youknow' and seat_row.coin_multiplier = 30 then 3
        else 1
      end;
      selected_count := required_shields;
    end if;

    if selected_count > 0 then
      if game_value not in ('youknow', 'blackjack') then
        raise exception 'Coin Shields are only available for YouKnow and Blackjack';
      end if;
      if game_value = 'blackjack'
         and selected_count > greatest(1, ceil(seat_row.bet::numeric / 1000)::integer) then
        raise exception 'Select no more Coin Shields than your bet can protect';
      end if;
      select balance into available from public.bf_coin_shields where user_id = auth.uid() for update;
      if coalesce(available, 0) < selected_count then
        raise exception 'You have % Coin Shield%s available', coalesce(available, 0),
          case when coalesce(available, 0) = 1 then '' else 's' end;
      end if;
    end if;

    update public.bf_mini_seats
    set coin_shield_opt_in = selected_count > 0,
        coin_shields_selected = selected_count
    where room_id = rid and user_id = auth.uid() and not is_bot;
  end if;

  if p_action = 'start' then perform public.bf_mini_charge_start_shields(rid); end if;
  return rid;
end
$function$;
revoke all on function public.bf_mini_lobby_before_connect_four_player_order(text, jsonb)
  from public, anon, authenticated;

-- Apply only the unused loss amount, capped by the player's selected shields.
do $patch$
declare
  definition text;
  changed text;
  old_youknow text := 'protected:=greatest(0,-amount); IF amount<0 THEN amount:=0; END IF;';
  new_youknow text := 'protected:=public.bf_coin_shield_protection_for_loss(-(amount::bigint),greatest(s.coin_shields_used,1)); amount:=amount+protected;';
  old_blackjack text := 'protected:=s.bet; amount:=s.bet;';
  new_blackjack text := 'protected:=public.bf_coin_shield_protection_for_loss(s.bet::bigint,greatest(s.coin_shields_used,1)); amount:=protected;';
begin
  definition := pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
  changed := definition;
  if position(new_youknow in changed) = 0 then
    if position(old_youknow in changed) = 0 then
      raise exception 'Could not find YouKnow Coin Shield settlement';
    end if;
    changed := replace(changed, old_youknow, new_youknow);
  end if;
  if position(new_blackjack in changed) = 0 then
    if position(old_blackjack in changed) = 0 then
      raise exception 'Could not find Blackjack Coin Shield settlement';
    end if;
    changed := replace(changed, old_blackjack, new_blackjack);
  end if;
  if changed = definition then raise exception 'Coin Shield protection units are already installed'; end if;
  execute changed;
end
$patch$;

alter table public.bf_complex_match_rewards
  add column if not exists lane_sweep_bonus integer not null default 0;
alter table public.bf_complex_match_rewards
  drop constraint if exists bf_complex_match_rewards_lane_sweep_bonus_check,
  add constraint bf_complex_match_rewards_lane_sweep_bonus_check
    check (lane_sweep_bonus in (0, 250));

create or replace function public.bf_complex_three_lane_sweep(
  p_state jsonb,
  p_winner uuid,
  p_opponent text
) returns boolean
language plpgsql immutable
set search_path = public, pg_temp
as $function$
declare
  lane_row jsonb;
  lane_id text;
  factor_id text;
  opponent_id text := p_opponent;
  winner_score numeric;
  opponent_score numeric;
  won_lanes integer := 0;
begin
  if p_state is null or p_winner is null
     or jsonb_typeof(p_state->'lanes') is distinct from 'array'
     or jsonb_array_length(p_state->'lanes') <> 3
     or p_state#>>'{result,winner}' is distinct from p_winner::text then
    return false;
  end if;
  if opponent_id is null then
    select player->>'userId' into opponent_id
    from jsonb_array_elements(coalesce(p_state->'players', '[]'::jsonb)) player
    where player->>'userId' is not null and player->>'userId' <> p_winner::text
    limit 1;
  end if;
  if opponent_id is null then return false; end if;

  for lane_row in select value from jsonb_array_elements(p_state->'lanes')
  loop
    lane_id := lane_row->>'id';
    factor_id := lane_row->>'factor';
    if lane_id is null then return false; end if;

    if factor_id = 'stampede' then
      select count(*) into winner_score
      from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) card
      where card->>'ownerId' = p_winner::text
        and card->>'lane' = lane_id
        and coalesce((card->>'destroyed')::boolean, false) = false
        and coalesce((card->>'staged')::boolean, false) = false;
      select count(*) into opponent_score
      from jsonb_array_elements(coalesce(p_state->'board', '[]'::jsonb)) card
      where card->>'ownerId' = opponent_id
        and card->>'lane' = lane_id
        and coalesce((card->>'destroyed')::boolean, false) = false
        and coalesce((card->>'staged')::boolean, false) = false;
    else
      winner_score := coalesce((p_state#>>array['result','laneTotals',p_winner::text,lane_id])::numeric, 0);
      opponent_score := coalesce((p_state#>>array['result','laneTotals',opponent_id,lane_id])::numeric, 0);
    end if;

    if factor_id = 'lowest_wins' then
      if winner_score >= opponent_score then return false; end if;
    else
      if winner_score <= opponent_score then return false; end if;
    end if;
    won_lanes := won_lanes + 1;
  end loop;
  return won_lanes = 3;
end
$function$;
revoke all on function public.bf_complex_three_lane_sweep(jsonb, uuid, text)
  from public, anon, authenticated;

do $patch$
declare
  definition text;
  changed text;
  old_anchor text;
  new_anchor text;
begin
  definition := pg_get_functiondef('public.bf_complex_settle_completed_match(uuid,uuid)'::regprocedure);
  if position('v_lane_sweep_bonus integer := 0;' in definition) = 0 then
    definition := replace(definition, 'v_weekend_multiplier integer := 1;',
      'v_weekend_multiplier integer := 1;' || chr(10) || '  v_lane_sweep_bonus integer := 0;');
  end if;
  changed := definition;
  old_anchor := 'v_awarded_bonus := v_base_bonus * v_weekend_multiplier;';
  new_anchor := old_anchor || chr(10) ||
    '  v_lane_sweep_bonus := case when v_match.roguelite_run_id is null and public.bf_complex_three_lane_sweep(' ||
    'v_match.state, p_winner, (case when p_winner = v_match.host_user_id then v_match.guest_user_id else v_match.host_user_id end)::text' ||
    ') then 250 else 0 end;';
  if position('v_lane_sweep_bonus := case' in changed) = 0 then
    if position(old_anchor in changed) = 0 then raise exception 'Complex match reward anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;

  old_anchor := '  insert into public.bf_complex_match_rewards (' || chr(10) ||
    '    match_id, user_id, outcome, current_streak, base_streak_bonus, streak_bonus, weekend_multiplier' || chr(10) ||
    '  )';
  new_anchor := '  insert into public.bf_complex_match_rewards (' || chr(10) ||
    '    match_id, user_id, outcome, current_streak, base_streak_bonus, streak_bonus, weekend_multiplier, lane_sweep_bonus' || chr(10) ||
    '  )';
  if position('weekend_multiplier, lane_sweep_bonus' in changed) = 0 then
    if position(old_anchor in changed) = 0 then raise exception 'Complex reward receipt anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;
  changed := replace(changed,
    '(p_match, p_winner, ''win'', v_streak, v_base_bonus, v_awarded_bonus, v_weekend_multiplier),',
    '(p_match, p_winner, ''win'', v_streak, v_base_bonus, v_awarded_bonus, v_weekend_multiplier, v_lane_sweep_bonus),');
  changed := replace(changed,
    '      0,' || chr(10) || '      1' || chr(10) || '    );',
    '      0,' || chr(10) || '      1,' || chr(10) || '      0' || chr(10) || '    );');
  old_anchor := '  );' || chr(10) || chr(10) || '  insert into public.bf_complex_match_rewards (';
  new_anchor := '  );' || chr(10) ||
    '  if v_lane_sweep_bonus > 0 then' || chr(10) ||
    '    perform public.bf_credit_coins(' || chr(10) ||
    '      p_winner, ''complex-lane-sweep:'' || p_match::text, ''match'', v_lane_sweep_bonus::bigint,' || chr(10) ||
    '      jsonb_build_object(''mode'', ''complex'', ''match_id'', p_match, ''outcome'', ''win'',' || chr(10) ||
    '        ''all_lanes_won'', true, ''lane_sweep_bonus'', v_lane_sweep_bonus, ''fixed_coin_reward'', true)' || chr(10) ||
    '    );' || chr(10) ||
    '  end if;' || chr(10) || chr(10) ||
    '  insert into public.bf_complex_match_rewards (';
  if position('complex-lane-sweep:' in changed) = 0 then
    if position(old_anchor in changed) = 0 then raise exception 'Complex lane sweep credit anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;
  if position('v_lane_sweep_bonus' in changed) = 0 then raise exception 'Could not add Complex lane sweep reward'; end if;
  execute changed;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_anchor text;
  new_anchor text;
begin
  definition := pg_get_functiondef('public.bf_complex_match_bot_settle(uuid,boolean)'::regprocedure);
  if position('v_lane_sweep_bonus integer := 0;' in definition) = 0 then
    definition := replace(definition, 'v_weekend_multiplier integer := 1;',
      'v_weekend_multiplier integer := 1;' || chr(10) || '  v_lane_sweep_bonus integer := 0;');
  end if;
  changed := definition;
  old_anchor := 'v_awarded_bonus := v_base_bonus * v_weekend_multiplier;';
  new_anchor := old_anchor || chr(10) ||
    '    v_lane_sweep_bonus := case when public.bf_complex_three_lane_sweep(' ||
    'v_match.state, v_match.host_user_id, v_match.guest_user_id::text' ||
    ') then 250 else 0 end;';
  if position('v_lane_sweep_bonus := case' in changed) = 0 then
    if position(old_anchor in changed) = 0 then raise exception 'Complex bot reward anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;
  old_anchor := '    perform public.bf_credit_coins(';
  if position('complex-lane-sweep:' in changed) = 0 then
    -- Insert the separate sweep receipt after the existing streak credit.
    old_anchor := '    );' || chr(10) || '  else' || chr(10) || '    v_outcome := ''draw'';';
    new_anchor := '    );' || chr(10) ||
      '    if v_lane_sweep_bonus > 0 then' || chr(10) ||
      '      perform public.bf_credit_coins(' || chr(10) ||
      '        v_match.host_user_id, ''complex-lane-sweep:'' || p_match::text, ''match'', v_lane_sweep_bonus::bigint,' || chr(10) ||
      '        jsonb_build_object(''mode'', ''complex'', ''match_id'', p_match, ''outcome'', ''win'',' || chr(10) ||
      '          ''all_lanes_won'', true, ''lane_sweep_bonus'', v_lane_sweep_bonus, ''fixed_coin_reward'', true)' || chr(10) ||
      '      );' || chr(10) ||
      '    end if;' || chr(10) ||
      '  else' || chr(10) ||
      '    v_outcome := ''draw'';';
    if position(old_anchor in changed) = 0 then raise exception 'Complex bot lane sweep credit anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;
  old_anchor := 'match_id, user_id, outcome, current_streak, base_streak_bonus, streak_bonus, weekend_multiplier';
  new_anchor := old_anchor || ', lane_sweep_bonus';
  if position('weekend_multiplier, lane_sweep_bonus' in changed) = 0 then
    if position(old_anchor in changed) = 0 then raise exception 'Complex bot reward receipt anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;
  old_anchor := 'v_match.host_user_id, v_outcome, v_streak, v_base_bonus, v_awarded_bonus, v_weekend_multiplier';
  new_anchor := old_anchor || ', v_lane_sweep_bonus';
  if position('v_awarded_bonus, v_weekend_multiplier, v_lane_sweep_bonus' in changed) = 0 then
    if position(old_anchor in changed) = 0 then raise exception 'Complex bot reward values anchor not found'; end if;
    changed := replace(changed, old_anchor, new_anchor);
  end if;
  execute changed;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_anchor text := '''weekend_multiplier'', weekend_multiplier';
  new_anchor text := '''weekend_multiplier'', weekend_multiplier,' || chr(10) ||
    '    ''lane_sweep_bonus'', lane_sweep_bonus';
begin
  definition := pg_get_functiondef('public.bf_complex_match_load(uuid,uuid)'::regprocedure);
  if position('''lane_sweep_bonus'', lane_sweep_bonus' in definition) = 0 then
    if position(old_anchor in definition) = 0 then raise exception 'Complex match reward load anchor not found'; end if;
    changed := replace(definition, old_anchor, new_anchor);
    execute changed;
  end if;
end
$patch$;

notify pgrst, 'reload schema';
commit;
