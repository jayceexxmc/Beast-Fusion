begin;
set local lock_timeout = '5s';

-- Online Arena reward rows are client-visible through bf_online_state. Store
-- the multipliers used so the saved receipt matches the profile XP update.
alter table public.bf_rewards
  add column if not exists human_match_multiplier integer not null default 1,
  add column if not exists weekend_multiplier integer not null default 1;
alter table public.bf_rewards
  drop constraint if exists bf_rewards_xp_check,
  add constraint bf_rewards_xp_check check (xp between 1 and 2000),
  drop constraint if exists bf_rewards_human_match_multiplier_check,
  add constraint bf_rewards_human_match_multiplier_check
    check (human_match_multiplier in (1, 2)),
  drop constraint if exists bf_rewards_weekend_multiplier_check,
  add constraint bf_rewards_weekend_multiplier_check
    check (weekend_multiplier in (1, 2));

create or replace function public.bf_reward(p_match uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  m public.bf_matches;
  r public.bf_rooms;
  s public.bf_seats;
  top integer;
  a integer;
  b integer;
  v_winners integer[] := '{}';
  v_human_ids uuid[];
  v_xp integer;
  v_outcome text;
  before_level integer;
  after_level integer;
  added integer;
  v_turn_leads integer := 0;
  v_dominator_multiplier integer := 1;
  v_point_leader_multiplier integer := 1;
  v_multiplier integer := 1;
  v_human_multiplier integer := 1;
  v_weekend_multiplier integer := 1;
begin
  select * into m from public.bf_matches where id = p_match for update;
  if m.state <> 'completed' then raise exception 'Match is not complete'; end if;
  select * into r from public.bf_rooms where id = m.room_id;

  select coalesce(array_agg(distinct participant.user_id order by participant.user_id),
                  array[]::uuid[])
  into v_human_ids
  from public.bf_seats participant
  where participant.room_id = r.id
    and not participant.is_bot
    and participant.user_id is not null;
  v_weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;

  if r.mode = '2v2' then
    a := m.scores[1] + m.scores[3];
    b := m.scores[2] + m.scores[4];
    v_winners := case when a = b then array[0, 1, 2, 3]
      when a > b then array[0, 2] else array[1, 3] end;
  else
    select max(x) into top from unnest(m.scores) x;
    select array_agg(i - 1 order by i) into v_winners
    from generate_subscripts(m.scores, 1) i
    where case when r.mode = 'battle-royale' then
      (select count(*) from unnest(m.scores) other_score
       where other_score > m.scores[i]) < 2
    else m.scores[i] = top end;
  end if;
  update public.bf_matches set winners = v_winners where id = p_match;

  for s in
    select * from public.bf_seats
    where room_id = r.id and not is_bot and forfeited_at is null
    order by user_id
  loop
    v_outcome := case when r.mode = 'battle-royale' then
      case when s.seat = any(v_winners) then 'win' else 'loss' end
      when s.seat = any(v_winners) then
        case when (r.mode = '2v2' and cardinality(v_winners) = 4)
          or (r.mode <> '2v2' and cardinality(v_winners) > 1)
          then 'draw' else 'win' end
      else 'loss' end;

    v_xp := case when v_outcome = 'draw' then 70
      when v_outcome = 'loss' then 40
      when r.mode = 'battle-royale' then 120 else 100 end;

    select count(*)::integer into v_turn_leads
    from public.bf_turns t
    where t.match_id = m.id
      and jsonb_typeof(t.reveal->'points') = 'array'
      and (t.reveal->'points'->>s.seat) is not null
      and not exists (
        select 1 from jsonb_array_elements(t.reveal->'points')
          with ordinality as other(point, ordinality)
        where other.ordinality <> s.seat + 1
          and (other.point#>>'{}')::integer >=
              (t.reveal->'points'->>s.seat)::integer
      );
    v_dominator_multiplier :=
      case when coalesce(m.scores[s.seat + 1], 0) >= 30 then 2 else 1 end;
    v_point_leader_multiplier := case when v_turn_leads >= 4 then 2 else 1 end;
    v_multiplier := v_dominator_multiplier * v_point_leader_multiplier;
    v_xp := v_xp * v_multiplier;

    v_human_multiplier :=
      public.bf_human_match_reward_multiplier(s.user_id, v_human_ids);
    v_xp := public.bf_human_match_positive_reward(
      s.user_id, v_human_ids, v_xp::bigint
    )::integer;
    v_xp := v_xp * v_weekend_multiplier;

    perform set_config('bf.reward_match_id', p_match::text, true);
    perform set_config('bf.reward_room_id', r.id::text, true);
    select level into before_level
    from public.profiles where id = s.user_id for update;
    after_level := public.level_for_xp(
      (select total_xp from public.profiles where id = s.user_id) + v_xp
    );
    insert into public.bf_rewards(
      match_id, user_id, xp, outcome, level_before, level_after,
      human_match_multiplier, weekend_multiplier
    )
    values (
      p_match, s.user_id, v_xp, v_outcome, before_level, after_level,
      v_human_multiplier, v_weekend_multiplier
    )
    on conflict do nothing;
    get diagnostics added = row_count;
    if added = 1 then
      -- XP is already explicitly scaled above so the receipt stores the exact
      -- awarded total. Suppress only the trigger's second weekend multiplier.
      perform set_config('bf.weekend_skip_xp', 'true', true);
      perform set_config('bf.weekend_skip_account_xp', 'true', true);
      update public.profiles
      set total_xp = total_xp + v_xp,
          level = after_level,
          wins = wins + case when v_outcome = 'win' then 1 else 0 end,
          losses = losses + case when v_outcome = 'loss' then 1 else 0 end,
          matches_played = matches_played + 1
      where id = s.user_id;
    end if;
  end loop;

  update public.bf_rooms set status = 'completed', version = version + 1
  where id = r.id;
  delete from public.bf_activity where room_id = r.id;
  delete from public.bf_queue where room_id = r.id;
end
$function$;

create or replace function public.bf_match_coin_reward()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  rules public.bf_economy_rules;
  uid uuid;
  mid uuid;
  room uuid;
  xp integer;
  score integer := 0;
  score_multiplier integer := 1;
  turn_leads integer := 0;
  seat_index integer;
  dominator_multiplier integer := 1;
  point_leader_multiplier integer := 1;
  outcome text;
  mode text;
  prefix text;
  streak integer;
  base integer;
  bonus integer;
  human_ids uuid[] := array[]::uuid[];
  human_multiplier integer := 1;
  base_reward bigint := 0;
  human_scaled_reward bigint := 0;
begin
  select * into rules from public.bf_economy_rules;
  if tg_table_name = 'matches' then
    if old.xp_awarded > 0 or new.xp_awarded <= 0 or new.status <> 'completed' then
      return new;
    end if;
    uid := new.owner_id;
    mid := new.id;
    xp := new.xp_awarded;
    outcome := new.outcome;
    mode := new.mode;
    prefix := 'solo:';
    score := coalesce(new.scores[1], 0);
  else
    uid := new.user_id;
    mid := new.match_id;
    xp := new.xp;
    outcome := new.outcome;
    prefix := 'online:';
    select r.mode, r.id, m.scores[seat.seat + 1], seat.seat
      into mode, room, score, seat_index
    from public.bf_matches m
    join public.bf_rooms r on r.id = m.room_id
    join public.bf_seats seat
      on seat.room_id = r.id and seat.user_id = uid and not seat.is_bot
    where m.id = mid;

    select coalesce(array_agg(distinct participant.user_id
                              order by participant.user_id),
                    array[]::uuid[])
      into human_ids
    from public.bf_seats participant
    where participant.room_id = room
      and not participant.is_bot
      and participant.user_id is not null;

    select count(*)::integer into turn_leads
    from public.bf_turns t
    where t.match_id = mid
      and jsonb_typeof(t.reveal->'points') = 'array'
      and (t.reveal->'points'->>seat_index) is not null
      and not exists (
        select 1 from jsonb_array_elements(t.reveal->'points')
          with ordinality as other(point, ordinality)
        where other.ordinality <> seat_index + 1
          and (other.point#>>'{}')::integer >=
              (t.reveal->'points'->>seat_index)::integer
      );
  end if;
  if outcome not in ('win', 'loss', 'draw') or outcome is null then
    raise exception 'Invalid arena reward outcome';
  end if;

  insert into public.bf_wallets(user_id) values (uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id = uid for update;
  if exists (
    select 1 from public.bf_coin_events
    where user_id = uid and event_key = prefix || mid
  ) then return new; end if;

  insert into public.bf_arena_streaks(user_id) values (uid) on conflict do nothing;
  update public.bf_arena_streaks
  set current_streak = case when outcome = 'win' then current_streak + 1 else 0 end,
      updated_at = clock_timestamp()
  where user_id = uid
  returning current_streak into streak;
  base := case when outcome = 'draw' then rules.draw
    when outcome = 'loss' then rules.loss
    when mode = 'battle-royale' then rules.royale_win else rules.win end;
  bonus := case when outcome = 'win' then streak * 5 else 0 end;
  dominator_multiplier := case when coalesce(score, 0) >= 30 then 2 else 1 end;
  point_leader_multiplier := case when turn_leads >= 4 then 2 else 1 end;
  score_multiplier := dominator_multiplier * point_leader_multiplier;

  if tg_table_name = 'bf_rewards' then
    human_multiplier := public.bf_human_match_reward_multiplier(uid, human_ids);
    base_reward := (base::bigint + bonus::bigint) * score_multiplier;
    human_scaled_reward := public.bf_human_match_positive_reward(
      uid, human_ids, base_reward
    );
    perform public.bf_credit_coins(
      uid,
      prefix || mid,
      'match',
      human_scaled_reward,
      jsonb_strip_nulls(jsonb_build_object(
        'match_id', mid, 'room_id', room, 'mode', mode, 'outcome', outcome,
        'xp', xp, 'base_coins', base, 'streak_bonus', bonus,
        'win_streak', streak, 'match_score', score,
        'score_bonus_multiplier', score_multiplier,
        'match_bonus_multiplier', score_multiplier,
        'dominator_multiplier', dominator_multiplier,
        'point_leader_multiplier', point_leader_multiplier,
        'point_leader_turns', turn_leads,
        'human_match_multiplier', human_multiplier,
        'base_match_coin_reward', base_reward
      ))
    );
  else
    base_reward := (base::bigint + bonus::bigint) * score_multiplier;
    perform public.bf_credit_coins(
      uid, prefix || mid, 'match', base_reward,
      jsonb_strip_nulls(jsonb_build_object(
        'match_id', mid, 'room_id', room, 'mode', mode, 'outcome', outcome,
        'xp', xp, 'base_coins', base, 'streak_bonus', bonus,
        'win_streak', streak, 'match_score', score,
        'score_bonus_multiplier', score_multiplier,
        'match_bonus_multiplier', score_multiplier,
        'dominator_multiplier', dominator_multiplier
      ))
    );
  end if;
  return new;
end
$function$;

alter table public.bf_complex_match_rewards
  add column if not exists human_match_multiplier integer not null default 1;
alter table public.bf_complex_match_rewards
  drop constraint if exists bf_complex_match_rewards_human_match_multiplier_check,
  add constraint bf_complex_match_rewards_human_match_multiplier_check
    check (human_match_multiplier in (1, 2)),
  drop constraint if exists bf_complex_match_rewards_lane_sweep_bonus_check,
  add constraint bf_complex_match_rewards_lane_sweep_bonus_check
    check (lane_sweep_bonus in (0, 250, 500, 1000));

create or replace function public.bf_complex_match_load(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_match public.bf_complex_matches;
  v_reward jsonb;
begin
  select * into v_match
  from public.bf_complex_matches m
  where m.id = p_match and (m.host_user_id = p_user or m.guest_user_id = p_user);
  if not found then raise exception 'Complex Mode match not found.'; end if;

  select jsonb_build_object(
    'outcome', outcome,
    'current_streak', current_streak,
    'base_streak_bonus', base_streak_bonus,
    'streak_bonus', streak_bonus,
    'weekend_multiplier', weekend_multiplier,
    'lane_sweep_bonus', lane_sweep_bonus,
    'human_match_multiplier', human_match_multiplier
  )
  into v_reward
  from public.bf_complex_match_rewards
  where match_id = p_match and user_id = p_user;

  return to_jsonb(v_match) || jsonb_build_object('reward', v_reward);
end;
$function$;

create or replace function public.bf_complex_settle_completed_match(
  p_match uuid,
  p_winner uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_match public.bf_complex_matches;
  v_week_start date;
  v_streak integer := 0;
  v_base_bonus integer := 0;
  v_awarded_bonus integer := 0;
  v_weekend_multiplier integer := 1;
  v_human_multiplier integer := 1;
  v_lane_sweep_bonus integer := 0;
  v_awarded_lane_sweep_bonus integer := 0;
  v_lane_sweep_weekend_multiplier integer := 1;
begin
  select * into v_match
  from public.bf_complex_matches
  where id = p_match
  for update;

  if not found or v_match.status <> 'complete' then
    raise exception 'Complex Mode match is not complete.';
  end if;
  if p_winner is not null
    and p_winner not in (v_match.host_user_id, v_match.guest_user_id) then
    raise exception 'Complex Mode winner is not a match participant.';
  end if;
  if exists (
    select 1 from public.bf_complex_match_rewards where match_id = p_match
  ) then
    return;
  end if;

  if v_match.roguelite_run_id is null
    and not coalesce(v_match.guest_is_bot, false)
    and v_match.guest_user_id is not null
    and v_match.host_user_id <> v_match.guest_user_id then
    v_human_multiplier := public.bf_human_match_reward_multiplier(
      v_match.host_user_id,
      array[v_match.host_user_id, v_match.guest_user_id]
    );
  end if;
  v_weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;

  insert into public.bf_complex_mode_streaks (user_id)
  values (v_match.host_user_id), (v_match.guest_user_id)
  on conflict (user_id) do nothing;
  perform 1
  from public.bf_complex_mode_streaks
  where user_id in (v_match.host_user_id, v_match.guest_user_id)
  order by user_id
  for update;

  if p_winner is null then
    update public.bf_complex_mode_streaks
    set current_streak = 0, updated_at = clock_timestamp()
    where user_id in (v_match.host_user_id, v_match.guest_user_id);

    insert into public.bf_complex_match_rewards (
      match_id, user_id, outcome, current_streak, human_match_multiplier
    )
    values
      (p_match, v_match.host_user_id, 'draw', 0, v_human_multiplier),
      (p_match, v_match.guest_user_id, 'draw', 0, v_human_multiplier);
    return;
  end if;

  update public.bf_complex_mode_streaks
  set current_streak = current_streak + 1,
      best_streak = greatest(best_streak, current_streak + 1),
      updated_at = clock_timestamp()
  where user_id = p_winner
  returning current_streak into v_streak;

  update public.bf_complex_mode_streaks
  set current_streak = 0, updated_at = clock_timestamp()
  where user_id = case
    when p_winner = v_match.host_user_id then v_match.guest_user_id
    else v_match.host_user_id
  end;

  v_week_start := public.bf_ranked_week_start(v_match.updated_at);
  insert into public.bf_complex_weekly_wins (user_id, week_start, wins)
  values (p_winner, v_week_start, 1)
  on conflict (user_id, week_start) do update
    set wins = public.bf_complex_weekly_wins.wins + 1,
        updated_at = clock_timestamp();

  v_base_bonus := v_streak * 5;
  v_awarded_bonus :=
    v_base_bonus * v_weekend_multiplier * v_human_multiplier;
  v_lane_sweep_bonus := case
    when v_match.roguelite_run_id is null
      and public.bf_complex_three_lane_sweep(
        v_match.state,
        p_winner,
        (case when p_winner = v_match.host_user_id
          then v_match.guest_user_id else v_match.host_user_id end)::text
      )
      then 250
    else 0
  end;
  v_lane_sweep_weekend_multiplier := case
    when v_human_multiplier = 2 then v_weekend_multiplier else 1 end;
  v_awarded_lane_sweep_bonus :=
    v_lane_sweep_bonus * v_human_multiplier * v_lane_sweep_weekend_multiplier;

  perform public.bf_credit_coins(
    p_winner,
    'complex-streak:' || p_match::text,
    'match',
    v_awarded_bonus::bigint,
    jsonb_build_object(
      'mode', 'complex',
      'match_id', p_match,
      'outcome', 'win',
      'win_streak', v_streak,
      'streak_bonus', v_base_bonus,
      'fixed_coin_reward', true,
      'base_coin_reward', v_base_bonus,
      'human_match_multiplier', v_human_multiplier,
      'weekend_reward_multiplier', v_weekend_multiplier
    )
  );
  if v_awarded_lane_sweep_bonus > 0 then
    perform public.bf_credit_coins(
      p_winner,
      'complex-lane-sweep:' || p_match::text,
      'match',
      v_awarded_lane_sweep_bonus::bigint,
      jsonb_build_object(
        'mode', 'complex',
        'match_id', p_match,
        'outcome', 'win',
        'all_lanes_won', true,
        'lane_sweep_bonus', v_awarded_lane_sweep_bonus,
        'base_lane_sweep_bonus', v_lane_sweep_bonus,
        'fixed_coin_reward', true,
        'human_match_multiplier', v_human_multiplier,
        'weekend_reward_multiplier', v_lane_sweep_weekend_multiplier
      )
    );
  end if;

  insert into public.bf_complex_match_rewards (
    match_id, user_id, outcome, current_streak, base_streak_bonus,
    streak_bonus, weekend_multiplier, lane_sweep_bonus, human_match_multiplier
  )
  values
    (
      p_match, p_winner, 'win', v_streak, v_base_bonus,
      v_awarded_bonus, v_weekend_multiplier, v_awarded_lane_sweep_bonus,
      v_human_multiplier
    ),
    (
      p_match,
      case when p_winner = v_match.host_user_id
        then v_match.guest_user_id else v_match.host_user_id end,
      'loss', 0, 0, 0, 1, 0, v_human_multiplier
    );
end;
$function$;

revoke all on function public.bf_reward(uuid) from public, anon, authenticated;
revoke all on function public.bf_match_coin_reward() from public, anon, authenticated;
revoke all on function public.bf_complex_settle_completed_match(uuid, uuid)
  from public, anon, authenticated;

select pg_notify('pgrst', 'reload schema');
commit;
