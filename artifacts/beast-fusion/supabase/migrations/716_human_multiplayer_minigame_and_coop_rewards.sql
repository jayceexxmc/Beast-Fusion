begin;
set local lock_timeout = '5s';

-- Resolve original human identities from durable server-side membership, not
-- whoever currently controls a seat after a disconnect or bot takeover.
create or replace function public.bf_human_match_participant_ids(
  p_game text,
  p_match_id uuid
)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  participant_ids uuid[] := array[]::uuid[];
begin
  if p_game in ('war','youknow','blackjack','connect_four','chess','checkers') then
    select coalesce(array_agg(distinct s.user_id order by s.user_id), array[]::uuid[])
    into participant_ids
    from public.bf_mini_rooms r
    join public.bf_mini_seats s on s.room_id = r.id
    where r.id = p_match_id
      and r.game = p_game
      and not s.is_bot
      and s.user_id is not null;
  elsif p_game = 'trophy_wars' then
    select coalesce(array_agg(distinct participant.user_id order by participant.user_id),
                    array[]::uuid[])
    into participant_ids
    from public.bf_trophy_wars_matches m
    cross join lateral unnest(array[m.user_id, m.co_op_user_id]) as participant(user_id)
    where m.id = p_match_id
      and m.co_op_user_id is not null
      and participant.user_id is not null;
  elsif p_game = 'room_raid' then
    select coalesce(array_agg(distinct a.user_id order by a.user_id), array[]::uuid[])
    into participant_ids
    from public.bf_room_raid_awards a
    where a.room_id = p_match_id;
  end if;

  return participant_ids;
end;
$function$;

revoke all on function public.bf_human_match_participant_ids(text, uuid)
  from public, anon, authenticated;
grant execute on function public.bf_human_match_participant_ids(text, uuid)
  to service_role;

-- Persist the actual awarded amounts and both multipliers in existing
-- idempotency receipts.
alter table public.bf_mini_xp_rewards
  add column if not exists human_match_multiplier integer not null default 1,
  add column if not exists weekend_multiplier integer not null default 1;
alter table public.bf_mini_xp_rewards
  drop constraint if exists bf_mini_xp_rewards_human_match_multiplier_check,
  add constraint bf_mini_xp_rewards_human_match_multiplier_check
    check (human_match_multiplier in (1, 2)),
  drop constraint if exists bf_mini_xp_rewards_weekend_multiplier_check,
  add constraint bf_mini_xp_rewards_weekend_multiplier_check
    check (weekend_multiplier in (1, 2));

do $constraints$
declare
  xp_att smallint;
  constraint_row record;
begin
  select attnum into xp_att
  from pg_attribute
  where attrelid = 'public.bf_mini_xp_rewards'::regclass
    and attname = 'xp' and not attisdropped;
  for constraint_row in
    select conname from pg_constraint
    where conrelid = 'public.bf_mini_xp_rewards'::regclass
      and contype = 'c' and xp_att = any(conkey)
  loop
    execute format('alter table public.bf_mini_xp_rewards drop constraint %I',
                   constraint_row.conname);
  end loop;
  alter table public.bf_mini_xp_rewards
    add constraint bf_mini_xp_rewards_xp_human_weekend_check
    check (xp in (25, 40, 50, 70, 80, 100, 140, 160, 200, 280, 400, 800, 1600, 3200));
end
$constraints$;

alter table public.bf_mini_card_play_rewards
  add column if not exists human_match_multiplier integer not null default 1,
  add column if not exists weekend_multiplier integer not null default 1;
alter table public.bf_mini_card_play_rewards
  drop constraint if exists bf_mini_card_play_rewards_human_match_multiplier_check,
  add constraint bf_mini_card_play_rewards_human_match_multiplier_check
    check (human_match_multiplier in (1, 2)),
  drop constraint if exists bf_mini_card_play_rewards_weekend_multiplier_check,
  add constraint bf_mini_card_play_rewards_weekend_multiplier_check
    check (weekend_multiplier in (1, 2));
do $constraints$
declare
  xp_att smallint;
  constraint_row record;
begin
  select attnum into xp_att
  from pg_attribute
  where attrelid = 'public.bf_mini_card_play_rewards'::regclass
    and attname = 'account_xp' and not attisdropped;
  for constraint_row in
    select conname from pg_constraint
    where conrelid = 'public.bf_mini_card_play_rewards'::regclass
      and contype = 'c' and xp_att = any(conkey)
  loop
    execute format('alter table public.bf_mini_card_play_rewards drop constraint %I',
                   constraint_row.conname);
  end loop;
  alter table public.bf_mini_card_play_rewards
    add constraint bf_mini_card_play_rewards_account_xp_human_weekend_check
    check (account_xp in (1, 2, 4));
end
$constraints$;

alter table public.bf_minigame_daily_first_win_bonus
  add column if not exists human_match_multiplier integer not null default 1,
  add column if not exists weekend_multiplier integer not null default 1;
alter table public.bf_minigame_daily_first_win_bonus
  drop constraint if exists bf_minigame_daily_first_win_bonus_human_match_multiplier_check,
  add constraint bf_minigame_daily_first_win_bonus_human_match_multiplier_check
    check (human_match_multiplier in (1, 2)),
  drop constraint if exists bf_minigame_daily_first_win_bonus_weekend_multiplier_check,
  add constraint bf_minigame_daily_first_win_bonus_weekend_multiplier_check
    check (weekend_multiplier in (1, 2));
do $constraints$
declare
  coins_att smallint;
  xp_att smallint;
  constraint_row record;
begin
  select attnum into coins_att
  from pg_attribute
  where attrelid = 'public.bf_minigame_daily_first_win_bonus'::regclass
    and attname = 'coins' and not attisdropped;
  select attnum into xp_att
  from pg_attribute
  where attrelid = 'public.bf_minigame_daily_first_win_bonus'::regclass
    and attname = 'account_xp' and not attisdropped;
  for constraint_row in
    select conname from pg_constraint
    where conrelid = 'public.bf_minigame_daily_first_win_bonus'::regclass
      and contype = 'c'
      and (coins_att = any(conkey) or xp_att = any(conkey))
  loop
    execute format('alter table public.bf_minigame_daily_first_win_bonus drop constraint %I',
                   constraint_row.conname);
  end loop;
  alter table public.bf_minigame_daily_first_win_bonus
    add constraint bf_minigame_daily_first_win_bonus_coins_human_weekend_check
      check (coins in (100, 200, 400)),
    add constraint bf_minigame_daily_first_win_bonus_xp_human_weekend_check
      check (account_xp in (100, 200, 400));
end
$constraints$;

-- Regular multiplayer minigame account-XP awards keep their existing base
-- amounts; human and Double Weekend multipliers are applied once and saved in
-- the visible XP receipt.
create or replace function public.bf_mini_award_xp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  s public.bf_mini_seats;
  result jsonb;
  earned integer;
  before_level integer;
  after_level integer;
  total integer;
  added integer;
  original_human_ids uuid[];
  human_multiplier integer;
  weekend_multiplier integer;
  previous_weekend_skip_xp text;
  previous_weekend_skip_account_xp text;
begin
  if new.status <> 'completed' or old.status = 'completed'
    or new.game not in ('war','youknow','connect_four') then
    return new;
  end if;

  original_human_ids := public.bf_human_match_participant_ids(new.game, new.id);
  weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;

  for s in
    select * from public.bf_mini_seats
    where room_id = new.id and not is_bot and not forfeited and user_id is not null
    order by user_id
  loop
    select value into result
    from jsonb_array_elements(new.state->'results')
    where (value->>'seat')::integer = s.seat;
    if result->>'outcome' is null or result->>'outcome' not in ('win','loss','draw') then
      raise exception 'Invalid XP result';
    end if;

    earned := case when new.game = 'connect_four'
      then (public.bf_connect_four_reward(
        new.connect_four_difficulty, result->>'outcome'
      )->>'xp')::integer
      else case result->>'outcome' when 'win' then 100 when 'loss' then 40 else 70 end
    end;
    human_multiplier := public.bf_human_match_reward_multiplier(
      s.user_id, original_human_ids
    );
    earned := public.bf_human_match_positive_reward(
      s.user_id, original_human_ids, earned::bigint
    )::integer * weekend_multiplier;

    select total_xp, level into total, before_level
    from public.profiles where id = s.user_id for update;
    if not found then raise exception 'Player profile unavailable'; end if;
    after_level := public.level_for_xp(total + earned);

    insert into public.bf_mini_xp_rewards(
      room_id, user_id, seat, outcome, xp, level_before, level_after,
      human_match_multiplier, weekend_multiplier
    )
    values (
      new.id, s.user_id, s.seat, result->>'outcome', earned,
      before_level, after_level, human_multiplier, weekend_multiplier
    )
    on conflict do nothing;
    get diagnostics added = row_count;
    if added = 1 then
      perform set_config('bf.reward_match_id', '', true);
      perform set_config('bf.reward_room_id', new.id::text, true);
      previous_weekend_skip_xp := current_setting('bf.weekend_skip_xp', true);
      previous_weekend_skip_account_xp :=
        current_setting('bf.weekend_skip_account_xp', true);
      perform set_config('bf.weekend_skip_xp', 'true', true);
      perform set_config('bf.weekend_skip_account_xp', 'true', true);
      update public.profiles
      set total_xp = total_xp + earned, level = after_level
      where id = s.user_id;
      perform set_config(
        'bf.weekend_skip_xp', coalesce(previous_weekend_skip_xp, ''), true
      );
      perform set_config(
        'bf.weekend_skip_account_xp',
        coalesce(previous_weekend_skip_account_xp, ''), true
      );
    end if;
  end loop;
  return new;
end;
$function$;
revoke all on function public.bf_mini_award_xp() from public, anon, authenticated;

-- Per-card YouKnow bonuses are individually idempotent. Keep legacy one-coin
-- rooms fixed for solo/bot play, while eligible human rooms get the human and
-- weekend multipliers for both coin and account-XP bonuses.
create or replace function public.bf_mini_award_youknow_card_play()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  old_events jsonb;
  play_event jsonb;
  reward_seat integer;
  reward_step integer;
  reward_user uuid;
  reward_version integer;
  profile_xp integer;
  inserted_count integer;
  original_human_ids uuid[];
  human_multiplier integer;
  weekend_multiplier integer;
  xp_award integer;
  coin_award integer;
  previous_weekend_skip_xp text;
  previous_weekend_skip_account_xp text;
begin
  if new.game is distinct from 'youknow'
    or jsonb_typeof(new.state->'youknow_card_play_events') is distinct from 'array' then
    return new;
  end if;

  old_events := case
    when jsonb_typeof(old.state->'youknow_card_play_events') = 'array'
      then old.state->'youknow_card_play_events'
    else '[]'::jsonb
  end;
  original_human_ids := public.bf_human_match_participant_ids('youknow', new.id);

  for play_event in
    select candidate.value
    from jsonb_array_elements(new.state->'youknow_card_play_events') as candidate(value)
    where not exists (
      select 1 from jsonb_array_elements(old_events) as previous(value)
      where previous.value = candidate.value
    )
  loop
    if jsonb_typeof(play_event) is distinct from 'object'
      or coalesce(play_event->>'seat', '') !~ '^[0-3]$'
      or coalesce(play_event->>'step', '') !~ '^[1-9][0-9]*$' then
      continue;
    end if;

    reward_seat := (play_event->>'seat')::integer;
    reward_step := (play_event->>'step')::integer;
    select s.user_id, r.reward_version
    into reward_user, reward_version
    from public.bf_mini_seats s
    join public.bf_mini_rooms r on r.id = s.room_id
    where s.room_id = new.id and s.seat = reward_seat
      and not s.is_bot and s.user_id is not null;
    if not found then continue; end if;

    select p.total_xp into profile_xp
    from public.profiles p where p.id = reward_user for update;
    if not found then continue; end if;

    human_multiplier := public.bf_human_match_reward_multiplier(
      reward_user, original_human_ids
    );
    -- Card-play XP has historically skipped Double Weekend in bot/solo games.
    -- Human rooms opt in to the weekend multiplier without changing that rule.
    weekend_multiplier := case
      when human_multiplier = 2
        and public.bf_is_double_reward_weekend(clock_timestamp()) then 2
      else 1
    end;
    xp_award := human_multiplier * weekend_multiplier;

    coin_award := case when reward_version >= 5 then 2 else 1 end;
    insert into public.bf_mini_card_play_rewards(
      room_id, user_id, seat, step, coins, account_xp,
      human_match_multiplier, weekend_multiplier
    )
    values (
      new.id, reward_user, reward_seat, reward_step, coin_award, xp_award,
      human_multiplier, weekend_multiplier
    )
    on conflict(room_id, seat, step) do nothing;
    get diagnostics inserted_count = row_count;
    if inserted_count = 0 then continue; end if;

    if reward_version < 2 then
      perform public.bf_credit_coins(
        reward_user,
        'mini-card-play:' || new.id::text || ':' ||
          reward_seat::text || ':' || reward_step::text,
        'minigame',
        human_multiplier::bigint,
        jsonb_build_object(
          'game', 'youknow',
          'room_id', new.id,
          'seat', reward_seat,
          'card_play_step', reward_step,
          'fixed_coin_reward', human_multiplier = 1,
          'legacy_room', true,
          'human_match_multiplier', human_multiplier
        )
      );
      update public.bf_mini_card_play_rewards
      set coin_settled = true
      where room_id = new.id and seat = reward_seat and step = reward_step;
    end if;

    previous_weekend_skip_xp := current_setting('bf.weekend_skip_xp', true);
    previous_weekend_skip_account_xp :=
      current_setting('bf.weekend_skip_account_xp', true);
    perform set_config('bf.weekend_skip_xp', 'true', true);
    perform set_config('bf.weekend_skip_account_xp', 'true', true);
    perform set_config('bf.reward_match_id', '', true);
    perform set_config('bf.reward_room_id', new.id::text, true);
    update public.profiles p
    set total_xp = p.total_xp + xp_award,
        level = public.level_for_xp(p.total_xp + xp_award)
    where p.id = reward_user;
    perform set_config(
      'bf.weekend_skip_xp', coalesce(previous_weekend_skip_xp, ''), true
    );
    perform set_config(
      'bf.weekend_skip_account_xp',
      coalesce(previous_weekend_skip_account_xp, ''), true
    );
  end loop;
  return new;
end;
$function$;
revoke all on function public.bf_mini_award_youknow_card_play()
  from public, anon, authenticated, service_role;

-- The generic first-win bonus is still fixed for solo/bot games. In qualifying
-- multiplayer matches, scale its coins and account XP and keep the receipt
-- aligned with the exact award.
do $patch$
declare
  definition text;
  old text;
  replacement text;
begin
  definition := pg_get_functiondef(
    'public.bf_award_minigame_daily_first_win(uuid,text,uuid,timestamp with time zone)'::regprocedure
  );

  old := $old$declare
  game_day date;
  event_key text;
  inserted integer;
  prior_xp_skip text;
  changed integer;
begin$old$;
  replacement := $new$declare
  game_day date;
  event_key text;
  inserted integer;
  prior_xp_skip text;
  prior_account_xp_skip text;
  changed integer;
  original_human_ids uuid[];
  human_multiplier integer := 1;
  weekend_multiplier integer := 1;
  coin_amount integer := 100;
  xp_amount integer := 100;
begin$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame daily first-win declarations';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  game_day:=(p_completed_at at time zone 'America/New_York')::date;$old$;
  replacement := $new$  original_human_ids :=
    public.bf_human_match_participant_ids(p_game, p_match_id);
  human_multiplier := public.bf_human_match_reward_multiplier(
    p_user, original_human_ids
  );
  weekend_multiplier := case
    when human_multiplier = 2
      and public.bf_is_double_reward_weekend(p_completed_at) then 2
    else 1
  end;
  coin_amount := 100 * human_multiplier;
  xp_amount := 100 * human_multiplier * weekend_multiplier;
  game_day:=(p_completed_at at time zone 'America/New_York')::date;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame first-win day calculation';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  insert into public.bf_minigame_daily_first_win_bonus(user_id,game,eastern_day,match_id)
  values(p_user,p_game,game_day,p_match_id)$old$;
  replacement := $new$  insert into public.bf_minigame_daily_first_win_bonus(
    user_id, game, eastern_day, match_id, coins, account_xp,
    human_match_multiplier, weekend_multiplier
  )
  values(
    p_user, p_game, game_day, p_match_id,
    100 * human_multiplier * weekend_multiplier, xp_amount,
    human_multiplier, weekend_multiplier
  )$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame first-win receipt insertion';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$    100,
    jsonb_build_object(
      'game',p_game,
      'outcome','win',
      'daily_first_win_bonus',true,
      'fixed_coin_reward',true,
      'account_xp',100,
      'match_id',p_match_id,
      'eastern_day',game_day
    )$old$;
  replacement := $new$    coin_amount,
    jsonb_build_object(
      'game',p_game,
      'outcome','win',
      'daily_first_win_bonus',true,
      'fixed_coin_reward',human_multiplier = 1,
      'human_match_multiplier',human_multiplier,
      'weekend_multiplier',weekend_multiplier,
      'account_xp',xp_amount,
      'match_id',p_match_id,
      'eastern_day',game_day
    )$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame first-win coin credit';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  prior_xp_skip:=coalesce(current_setting('bf.weekend_skip_xp',true),'false');
  perform set_config('bf.weekend_skip_xp','true',true);
  update public.profiles
  set total_xp=total_xp+100,level=public.level_for_xp(total_xp+100)
  where id=p_user;
  get diagnostics changed=row_count;
  perform set_config('bf.weekend_skip_xp',prior_xp_skip,true);$old$;
  replacement := $new$  prior_xp_skip:=coalesce(current_setting('bf.weekend_skip_xp',true),'false');
  prior_account_xp_skip:=coalesce(current_setting('bf.weekend_skip_account_xp',true),'false');
  perform set_config('bf.weekend_skip_xp','true',true);
  perform set_config('bf.weekend_skip_account_xp','true',true);
  update public.profiles
  set total_xp=total_xp+xp_amount,level=public.level_for_xp(total_xp+xp_amount)
  where id=p_user;
  get diagnostics changed=row_count;
  perform set_config('bf.weekend_skip_xp',prior_xp_skip,true);
  perform set_config('bf.weekend_skip_account_xp',prior_account_xp_skip,true);$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame first-win XP credit';
  end if;
  definition := replace(definition, old, replacement);

  execute definition;
end
$patch$;

-- Apply the human multiplier in the canonical multiplayer settlement, after
-- wager/score rules and shield calculations. YouKnow's card-play coins are
-- kept distinct from signed score coins, so negative losses are never doubled.
do $patch$
declare
  definition text;
  old text;
  replacement text;
begin
  definition := pg_get_functiondef(
    'public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure
  );

  old := '  amount integer; protected integer; card_play_coins integer;';
  replacement := '  amount integer; protected integer; card_play_coins integer;' ||
    E'\n  original_human_ids uuid[] := array[]::uuid[];' ||
    E'\n  human_multiplier integer := 1;' ||
    E'\n  weekend_multiplier integer := 1;' ||
    E'\n  main_coin_amount integer := 0;' ||
    E'\n  base_card_play_coins integer := 0;' ||
    E'\n  settled_coin_amount bigint := 0;';
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame commit declarations';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  IF jsonb_typeof(p_state->'results')='array' AND r.game IN('war','youknow','connect_four') THEN
    PERFORM 1 FROM public.profiles WHERE id IN
      (SELECT user_id FROM public.bf_mini_seats WHERE room_id=p_room AND NOT is_bot)
      ORDER BY id FOR UPDATE;
  END IF;$old$;
  replacement := $new$  IF jsonb_typeof(p_state->'results')='array' THEN
    SELECT coalesce(array_agg(distinct seat.user_id order by seat.user_id), array[]::uuid[])
    INTO original_human_ids
    FROM public.bf_mini_seats seat
    WHERE seat.room_id=p_room AND NOT seat.is_bot AND seat.user_id IS NOT NULL;
  END IF;
  IF jsonb_typeof(p_state->'results')='array'
    AND r.game IN('war','youknow','connect_four','blackjack','chess','checkers') THEN
    PERFORM 1 FROM public.profiles WHERE id IN
      (SELECT user_id FROM public.bf_mini_seats WHERE room_id=p_room AND NOT is_bot)
      ORDER BY id FOR UPDATE;
  END IF;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame commit profile-lock block';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$        END IF;
        IF amount<>0 THEN$old$;
  replacement := $new$        END IF;

        base_card_play_coins := coalesce((result->>'card_play_coins')::integer, 0);
        card_play_coins := base_card_play_coins;
        IF r.reward_version < 5 THEN
          card_play_coins := card_play_coins * s.coin_multiplier;
        END IF;
        main_coin_amount := amount - card_play_coins;
        human_multiplier := public.bf_human_match_reward_multiplier(
          s.user_id, original_human_ids
        );
        weekend_multiplier := CASE
          WHEN human_multiplier = 2
            AND public.bf_is_double_reward_weekend(clock_timestamp()) THEN 2
          ELSE 1
        END;
        IF coalesce((result->>'coin_shield_used')::boolean,false) THEN
          -- A shield settles the complete original signed result. Do not turn
          -- the prevented loss into a positive reward by scaling card-play
          -- coins after the shield has already covered the balance.
          main_coin_amount := 0;
          card_play_coins := 0;
        ELSE
          IF main_coin_amount>0 THEN
            main_coin_amount := public.bf_human_match_positive_reward(
              s.user_id, original_human_ids, main_coin_amount::bigint
            )::integer * weekend_multiplier;
          END IF;
          IF card_play_coins>0 THEN
            card_play_coins := public.bf_human_match_positive_reward(
              s.user_id, original_human_ids, card_play_coins::bigint
            )::integer * weekend_multiplier;
          END IF;
        END IF;
        amount := main_coin_amount + card_play_coins;
        result := result || jsonb_build_object(
          'card_play_coins', card_play_coins,
          'base_card_play_coins', base_card_play_coins,
          'human_match_multiplier', human_multiplier,
          'weekend_multiplier', weekend_multiplier
        );
        IF amount<>0 THEN$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected YouKnow shield-to-settlement boundary';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$'coin_multiplier',s.coin_multiplier,'base_scored_coins',result->'base_scored_coins','card_play_coins',result->'card_play_coins'));$old$;
  replacement := $new$'coin_multiplier',s.coin_multiplier,
              'base_scored_coins',result->'base_scored_coins',
              'card_play_coins',result->'card_play_coins',
              'base_card_play_coins',result->'base_card_play_coins',
              'human_match_multiplier',result->'human_match_multiplier',
               'weekend_reward_multiplier',result->'weekend_multiplier'));$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected YouKnow coin-event details';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object('coins',amount) ELSE x END ORDER BY ord)$old$;
  replacement := $new$CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
             'coins',amount,'card_play_coins',card_play_coins,
             'human_match_multiplier',human_multiplier,
             'weekend_multiplier',weekend_multiplier) ELSE x END ORDER BY ord)$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected YouKnow final result receipt';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$        ELSIF amount>0 THEN
          PERFORM public.bf_credit_coins(s.user_id,'mini-result:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet));
        END IF;$old$;
  replacement := $new$        ELSIF amount>0 THEN
          human_multiplier := public.bf_human_match_reward_multiplier(
            s.user_id, original_human_ids
          );
          amount := public.bf_human_match_positive_reward(
            s.user_id, original_human_ids, amount::bigint
          )::integer;
          PERFORM public.bf_credit_coins(
            s.user_id, 'mini-result:'||p_room, 'minigame', amount,
            jsonb_build_object(
              'room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet,
              'human_match_multiplier',human_multiplier
            )
          );
          SELECT event.amount,
            coalesce((event.details->>'weekend_reward_multiplier')::integer, 1)
          INTO settled_coin_amount, weekend_multiplier
          FROM public.bf_coin_events event
          WHERE event.user_id=s.user_id
            AND event.event_key='mini-result:'||p_room::text;
          p_state := jsonb_set(p_state, '{results}', (
            SELECT jsonb_agg(
              CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
                'coins',settled_coin_amount,
                'human_match_multiplier',human_multiplier,
                'weekend_multiplier',weekend_multiplier
              ) ELSE x END ORDER BY ord
            )
            FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)
          ));
        END IF;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame positive coin settlement';
  end if;
  definition := replace(definition, old, replacement);

  execute definition;
end
$patch$;

-- Keep the match loader's XP receipt informative for clients that use it.
do $patch$
declare
  definition text;
  old text;
begin
  definition := pg_get_functiondef(
    'public.bf_mini_load(uuid,uuid,uuid)'::regprocedure
  );
  old := $old$'level_before',level_before,'level_after',level_after$old$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected minigame XP receipt JSON';
  end if;
  definition := replace(
    definition, old,
    $new$'level_before',level_before,'level_after',level_after,
       'human_match_multiplier',human_match_multiplier,
       'weekend_multiplier',weekend_multiplier$new$
  );
  execute definition;
end
$patch$;

-- Trophy Wars co-op: keep the existing coin/XP formula, forfeiture decision,
-- and weekend gem behavior, then add only the eligible human bonus.
do $patch$
declare
  definition text;
  old text;
  replacement text;
begin
  definition := pg_get_functiondef(
    'public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)'::regprocedure
  );
  old := $old$  gem_index integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin$old$;
  replacement := $new$  gem_index integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  original_human_ids uuid[];
  human_multiplier integer := 1;
  weekend_multiplier integer := 1;
  previous_weekend_skip_xp text;
  previous_weekend_skip_account_xp text;
begin$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Trophy Wars co-op reward declarations';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  if unearned_forfeit then
    coin_amount:=0;
    xp_amount:=0;
  end if;$old$;
  replacement := $new$  if unearned_forfeit then
    coin_amount:=0;
    xp_amount:=0;
  end if;
  original_human_ids := public.bf_human_match_participant_ids(
    'trophy_wars', p_match_id
  );
  human_multiplier := public.bf_human_match_reward_multiplier(
    p_user_id, original_human_ids
  );
  weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;
  coin_amount := public.bf_human_match_positive_reward(
    p_user_id, original_human_ids, coin_amount::bigint
  )::integer;
  xp_amount := public.bf_human_match_positive_reward(
    p_user_id, original_human_ids, xp_amount::bigint
  )::integer * weekend_multiplier;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Trophy Wars co-op forfeit boundary';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$        'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));$old$;
  replacement := $new$        'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited,
        'human_match_multiplier',human_multiplier));$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Trophy Wars co-op coin details';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$    perform public.bf_credit_coins(p_user_id,
      'trophy-wars-coop:'||p_match_id::text||':'||p_user_id::text,'minigame',coin_amount,
      jsonb_build_object('game','trophy_wars','match_id',p_match_id,
        'outcome',case when p_won then 'south' else 'north' end,
        'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited,
        'human_match_multiplier',human_multiplier));
  end if;$old$;
  replacement := $new$    perform public.bf_credit_coins(p_user_id,
      'trophy-wars-coop:'||p_match_id::text||':'||p_user_id::text,'minigame',coin_amount,
      jsonb_build_object('game','trophy_wars','match_id',p_match_id,
        'outcome',case when p_won then 'south' else 'north' end,
        'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited,
        'human_match_multiplier',human_multiplier));
    select amount into coin_amount from public.bf_coin_events
    where user_id=p_user_id
      and event_key='trophy-wars-coop:'||p_match_id::text||':'||p_user_id::text;
  end if;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Trophy Wars co-op coin credit block';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  if xp_amount>0 then
    update public.profiles set total_xp=total_xp+xp_amount,
      level=public.level_for_xp(total_xp+xp_amount) where id=p_user_id;
  end if;$old$;
  replacement := $new$  if xp_amount>0 then
    previous_weekend_skip_xp:=current_setting('bf.weekend_skip_xp',true);
    previous_weekend_skip_account_xp:=current_setting('bf.weekend_skip_account_xp',true);
    perform set_config('bf.weekend_skip_xp','true',true);
    perform set_config('bf.weekend_skip_account_xp','true',true);
    update public.profiles set total_xp=total_xp+xp_amount,
      level=public.level_for_xp(total_xp+xp_amount) where id=p_user_id;
    perform set_config('bf.weekend_skip_xp',coalesce(previous_weekend_skip_xp,''),true);
    perform set_config('bf.weekend_skip_account_xp',
      coalesce(previous_weekend_skip_account_xp,''),true);
  end if;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Trophy Wars co-op XP credit block';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  return jsonb_build_object('winner',case when p_won then 'south' else 'north' end,
    'coins',coin_amount,'xp',xp_amount,'gems',gem_amount,'knockouts',knockouts,
    'base_hits',base_hits,'forfeited',p_forfeited);$old$;
  replacement := $new$  return jsonb_build_object('winner',case when p_won then 'south' else 'north' end,
    'coins',coin_amount,'xp',xp_amount,'gems',gem_amount,'knockouts',knockouts,
    'base_hits',base_hits,'forfeited',p_forfeited,
    'human_match_multiplier',human_multiplier,'weekend_multiplier',weekend_multiplier);$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Trophy Wars co-op reward receipt';
  end if;
  definition := replace(definition, old, replacement);
  execute definition;
end
$patch$;

-- Room Raid claims are exactly-once. Multiply only the player's coin and
-- account-XP rewards; pet XP, items, variants, cosmetics and shields remain
-- governed by their existing rules.
do $patch$
declare
  definition text;
  old text;
  replacement text;
begin
  definition := pg_get_functiondef(
    'public.bf_room_raid_claim_reward(uuid,uuid)'::regprocedure
  );
  old := $old$ c public.cards;j jsonb;item public.bf_cosmetic_catalog;previous text;old_level integer;new_level integer;xp_amount integer;
begin$old$;
  replacement := $new$ c public.cards;j jsonb;item public.bf_cosmetic_catalog;previous text;old_level integer;new_level integer;xp_amount integer;
  original_human_ids uuid[];
  human_multiplier integer := 1;
  weekend_multiplier integer := 1;
  coin_amount integer := 0;
  previous_weekend_skip_xp text;
  previous_weekend_skip_account_xp text;
begin$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Room Raid claim declarations';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$ reward:=public.bf_room_raid_cosmetic_rewards(r.raid->'rewards');
 reward:=public.bf_room_raid_award_animal_card(p_user,reward);$old$;
  replacement := $new$  reward:=public.bf_room_raid_cosmetic_rewards(r.raid->'rewards');
  reward:=public.bf_room_raid_award_animal_card(p_user,reward);
  original_human_ids := public.bf_human_match_participant_ids('room_raid', p_room);
  human_multiplier := public.bf_human_match_reward_multiplier(
    p_user, original_human_ids
  );
  weekend_multiplier := case
    when human_multiplier = 2
      and public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Room Raid reward preparation';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$ if (reward->>'coins')::integer>0 then perform public.bf_credit_coins(p_user,'room-raid:'||p_room,'care',(reward->>'coins')::integer,jsonb_build_object('raid',p_room));end if;$old$;
  replacement := $new$  coin_amount := (reward->>'coins')::integer;
  if coin_amount>0 then
   coin_amount := public.bf_human_match_positive_reward(
     p_user, original_human_ids, coin_amount::bigint
   )::integer;
   perform public.bf_credit_coins(
     p_user,'room-raid:'||p_room,'care',coin_amount,
     jsonb_build_object(
       'raid',p_room,'human_match_multiplier',human_multiplier,
       'unscaled_coin_reward',(reward->>'coins')::integer
     )
   );
   select event.amount into coin_amount
   from public.bf_coin_events event
   where event.user_id=p_user and event.event_key='room-raid:'||p_room::text;
   reward:=jsonb_set(reward,'{coins}',to_jsonb(coin_amount),true);
  end if;
  reward:=reward||jsonb_build_object(
    'human_match_multiplier',human_multiplier,
    'weekend_multiplier',weekend_multiplier
  );$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Room Raid coin credit';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$ xp_amount:=(reward->>'account_xp')::integer;
 select level into old_level from public.profiles where id=p_user;
 perform set_config('bf.reward_match_id','',true);perform set_config('bf.reward_room_id','',true);
 update public.profiles set total_xp=total_xp+xp_amount,level=public.level_for_xp(total_xp+xp_amount) where id=p_user returning level into new_level;$old$;
  replacement := $new$  xp_amount := public.bf_human_match_positive_reward(
    p_user, original_human_ids, (reward->>'account_xp')::bigint
  )::integer * weekend_multiplier;
  reward := jsonb_set(reward,'{account_xp}',to_jsonb(xp_amount),true);
  select level into old_level from public.profiles where id=p_user;
  perform set_config('bf.reward_match_id','',true);
  perform set_config('bf.reward_room_id','',true);
  previous_weekend_skip_xp:=current_setting('bf.weekend_skip_xp',true);
  previous_weekend_skip_account_xp:=current_setting('bf.weekend_skip_account_xp',true);
  perform set_config('bf.weekend_skip_xp','true',true);
  perform set_config('bf.weekend_skip_account_xp','true',true);
  update public.profiles
  set total_xp=total_xp+xp_amount,
      level=public.level_for_xp(total_xp+xp_amount)
  where id=p_user returning level into new_level;
  perform set_config('bf.weekend_skip_xp',
    coalesce(previous_weekend_skip_xp,''),true);
  perform set_config('bf.weekend_skip_account_xp',
    coalesce(previous_weekend_skip_account_xp,''),true);$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Room Raid account XP credit';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$ if cp.card_id is not null then
  update public.bf_companions set xp=xp+(reward->>'pet_xp')::integer where card_id=cp.card_id;
 end if;$old$;
  replacement := $new$ if cp.card_id is not null then
  previous_weekend_skip_xp:=current_setting('bf.weekend_skip_xp',true);
  perform set_config('bf.weekend_skip_xp','true',true);
  update public.bf_companions set xp=xp+(reward->>'pet_xp')::integer where card_id=cp.card_id;
  perform set_config('bf.weekend_skip_xp',
    coalesce(previous_weekend_skip_xp,''),true);
 end if;$new$;
  if strpos(definition, old) = 0 then
    raise exception 'Unexpected Room Raid pet XP credit';
  end if;
  definition := replace(definition, old, replacement);
  execute definition;
end
$patch$;

revoke all on function public.bf_mini_award_xp() from public, anon, authenticated;
revoke all on function public.bf_mini_award_youknow_card_play()
  from public, anon, authenticated, service_role;
revoke all on function public.bf_trophy_wars_reward_coop_player(
  uuid, uuid, boolean, jsonb, boolean
) from public, anon, authenticated;
revoke all on function public.bf_room_raid_claim_reward(uuid, uuid)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
