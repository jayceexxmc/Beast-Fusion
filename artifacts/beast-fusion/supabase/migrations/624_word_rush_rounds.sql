begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.bf_word_rush_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  start_request_id uuid not null,
  grid_size integer not null check (grid_size in (4, 5, 6)),
  board text[] not null,
  duration_seconds integer not null check (duration_seconds in (90, 120, 150)),
  started_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz,
  result jsonb,
  constraint bf_word_rush_board_size_check check (cardinality(board) = grid_size * grid_size),
  constraint bf_word_rush_owner_request_unique unique (user_id, start_request_id)
);

create index if not exists bf_word_rush_user_recent_idx
  on public.bf_word_rush_rounds(user_id, started_at desc);

alter table public.bf_word_rush_rounds enable row level security;
revoke all on table public.bf_word_rush_rounds from public, anon, authenticated, service_role;

create or replace function public.bf_word_rush_start(
  p_user uuid,
  p_request uuid,
  p_grid_size integer,
  p_board text[]
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_round public.bf_word_rush_rounds;
  v_duration integer;
begin
  if p_user is null or p_request is null then raise exception 'A player and request are required'; end if;
  if p_grid_size not in (4, 5, 6) then raise exception 'Choose a supported grid size'; end if;
  if p_board is null or cardinality(p_board) <> p_grid_size * p_grid_size then raise exception 'The letter board is incomplete'; end if;
  if exists (select 1 from unnest(p_board) as letter where letter !~ '^[A-Z]$') then
    raise exception 'The letter board contains an invalid tile';
  end if;
  v_duration := case p_grid_size when 4 then 90 when 5 then 120 else 150 end;

  insert into public.bf_word_rush_rounds(user_id, start_request_id, grid_size, board, duration_seconds)
  values (p_user, p_request, p_grid_size, p_board, v_duration)
  on conflict (user_id, start_request_id) do nothing;

  select * into v_round
  from public.bf_word_rush_rounds
  where user_id = p_user and start_request_id = p_request
  for update;

  return jsonb_build_object(
    'round_id', v_round.id,
    'grid_size', v_round.grid_size,
    'board', to_jsonb(v_round.board),
    'duration_seconds', v_round.duration_seconds,
    'started_at', v_round.started_at
  );
end;
$$;

create or replace function public.bf_word_rush_get(p_user uuid, p_round uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_round public.bf_word_rush_rounds;
begin
  select * into v_round
  from public.bf_word_rush_rounds
  where id = p_round and user_id = p_user;
  if not found then raise exception 'Word Rush round not found'; end if;
  return jsonb_build_object(
    'round_id', v_round.id,
    'user_id', v_round.user_id,
    'grid_size', v_round.grid_size,
    'board', to_jsonb(v_round.board),
    'duration_seconds', v_round.duration_seconds,
    'started_at', v_round.started_at,
    'settled_at', v_round.settled_at,
    'result', v_round.result
  );
end;
$$;

create or replace function public.bf_word_rush_settle(
  p_user uuid,
  p_round uuid,
  p_request uuid,
  p_result jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_round public.bf_word_rush_rounds;
  v_word_count integer;
  v_length_coins integer;
  v_word_bonus integer;
  v_five_word_bonus integer;
  v_total integer;
  v_words_length integer;
  v_words_bonus integer;
  v_words_total integer;
  v_balance integer := 0;
  v_settled_at timestamptz;
  v_result jsonb;
begin
  if p_user is null or p_round is null or p_request is null or jsonb_typeof(p_result) <> 'object' then
    raise exception 'A valid round receipt is required';
  end if;

  select * into v_round
  from public.bf_word_rush_rounds
  where id = p_round and user_id = p_user
  for update;
  if not found then raise exception 'Word Rush round not found'; end if;
  if v_round.result is not null then return v_round.result; end if;
  if clock_timestamp() < v_round.started_at + make_interval(secs => v_round.duration_seconds) then
    raise exception 'The round timer is still running';
  end if;
  if p_result->>'round_id' <> p_round::text then raise exception 'The submitted round does not match'; end if;

  v_word_count := (p_result->>'word_count')::integer;
  v_length_coins := (p_result->>'length_coins')::integer;
  v_word_bonus := (p_result->>'word_bonus_coins')::integer;
  v_five_word_bonus := (p_result->>'five_word_bonus_coins')::integer;
  v_total := (p_result->>'coins')::integer;
  if v_word_count < 0 or v_word_count > 1000 or v_length_coins < 0 or v_word_bonus < 0 or v_five_word_bonus < 0 or v_total < 0 then
    raise exception 'The submitted reward totals are invalid';
  end if;
  if jsonb_typeof(p_result->'words') <> 'array' or jsonb_array_length(p_result->'words') <> v_word_count then
    raise exception 'The submitted word list does not match its tally';
  end if;
  select
    coalesce(sum((word->>'length_coins')::integer), 0),
    coalesce(sum((word->>'word_bonus_coins')::integer), 0),
    coalesce(sum((word->>'coins')::integer), 0)
  into v_words_length, v_words_bonus, v_words_total
  from jsonb_array_elements(p_result->'words') as word;
  if v_word_bonus <> v_word_count
    or v_five_word_bonus <> (v_word_count / 5) * 5
    or v_length_coins <> v_words_length
    or v_words_bonus <> v_word_count
    or v_words_total <> v_length_coins + v_word_bonus
    or v_total <> v_length_coins + v_word_bonus + v_five_word_bonus then
    raise exception 'The submitted reward breakdown is inconsistent';
  end if;

  if v_total > 0 then
    perform public.bf_credit_coins(
      p_user,
      'word-rush:' || p_round::text,
      'minigame',
      v_total,
      jsonb_build_object(
        'game', 'word_rush',
        'round_id', p_round,
        'request_id', p_request,
        'word_count', v_word_count,
        'length_coins', v_length_coins,
        'word_bonus_coins', v_word_bonus,
        'five_word_bonus_coins', v_five_word_bonus
      )
    );
  end if;
  select balance into v_balance from public.bf_wallets where user_id = p_user;
  v_settled_at := clock_timestamp();
  v_result := p_result || jsonb_build_object(
    'balance', coalesce(v_balance, 0),
    'settled_at', v_settled_at
  );
  update public.bf_word_rush_rounds
  set settled_at = v_settled_at, result = v_result
  where id = p_round and user_id = p_user;
  return v_result;
end;
$$;

revoke all on function public.bf_word_rush_start(uuid, uuid, integer, text[]) from public, anon, authenticated;
revoke all on function public.bf_word_rush_get(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_word_rush_settle(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.bf_word_rush_start(uuid, uuid, integer, text[]) to service_role;
grant execute on function public.bf_word_rush_get(uuid, uuid) to service_role;
grant execute on function public.bf_word_rush_settle(uuid, uuid, uuid, jsonb) to service_role;

commit;
