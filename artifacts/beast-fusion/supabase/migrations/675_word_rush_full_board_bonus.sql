begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.bf_word_rush_rounds
  add column if not exists cleared_board_count integer not null default 0;
alter table public.bf_word_rush_rounds
  add column if not exists cleared_words jsonb not null default '[]'::jsonb;
alter table public.bf_word_rush_rounds
  add column if not exists last_advance_request_id uuid;
alter table public.bf_word_rush_rounds
  add column if not exists last_advance_result jsonb;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.bf_word_rush_rounds'::regclass
      and conname = 'bf_word_rush_cleared_board_count_check'
  ) then
    alter table public.bf_word_rush_rounds
      add constraint bf_word_rush_cleared_board_count_check check (cleared_board_count >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.bf_word_rush_rounds'::regclass
      and conname = 'bf_word_rush_cleared_words_array_check'
  ) then
    alter table public.bf_word_rush_rounds
      add constraint bf_word_rush_cleared_words_array_check check (jsonb_typeof(cleared_words) = 'array');
  end if;
end;
$constraints$;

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
    'result', v_round.result,
    'cleared_board_count', v_round.cleared_board_count,
    'cleared_words', v_round.cleared_words
  );
end;
$$;

create or replace function public.bf_word_rush_advance(
  p_user uuid,
  p_round uuid,
  p_request uuid,
  p_words jsonb,
  p_board text[]
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_round public.bf_word_rush_rounds;
  v_words jsonb;
  v_result jsonb;
begin
  if p_user is null or p_round is null or p_request is null
    or jsonb_typeof(p_words) <> 'array' then
    raise exception 'A valid cleared board is required';
  end if;

  select * into v_round
  from public.bf_word_rush_rounds
  where id = p_round and user_id = p_user
  for update;
  if not found then raise exception 'Word Rush round not found'; end if;

  if v_round.last_advance_request_id = p_request and v_round.last_advance_result is not null then
    return v_round.last_advance_result;
  end if;
  if v_round.result is not null then raise exception 'The Word Rush round has already ended'; end if;
  if v_round.grid_size <> 6 then raise exception 'Only 6×6 boards can be replaced'; end if;
  if clock_timestamp() >= v_round.started_at + make_interval(secs => v_round.duration_seconds) then
    raise exception 'The round timer has ended';
  end if;
  if p_board is null or cardinality(p_board) <> 36
    or exists (select 1 from unnest(p_board) as letter where letter !~ '^[A-Z]$') then
    raise exception 'The replacement board is invalid';
  end if;
  if jsonb_array_length(p_words) = 0 or jsonb_array_length(p_words) > 5000 then
    raise exception 'The cleared word list is invalid';
  end if;

  select coalesce(jsonb_agg(word order by first_position), '[]'::jsonb)
  into v_words
  from (
    select distinct on (upper(item.word->>'word')) item.word, item.position as first_position
    from jsonb_array_elements(v_round.cleared_words || p_words)
      with ordinality as item(word, position)
    order by upper(item.word->>'word'), item.position
  ) unique_words;

  v_result := jsonb_build_object(
    'round_id', v_round.id,
    'grid_size', v_round.grid_size,
    'board', to_jsonb(p_board),
    'duration_seconds', v_round.duration_seconds,
    'started_at', v_round.started_at,
    'cleared_boards', v_round.cleared_board_count + 1
  );
  update public.bf_word_rush_rounds
  set board = p_board,
      cleared_words = v_words,
      cleared_board_count = cleared_board_count + 1,
      last_advance_request_id = p_request,
      last_advance_result = v_result
  where id = p_round and user_id = p_user;
  return v_result;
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
  v_current_words jsonb;
  v_words jsonb;
  v_word_count integer;
  v_length_coins integer;
  v_word_bonus integer;
  v_five_word_bonus integer;
  v_full_board_bonus integer;
  v_total integer;
  v_words_length integer;
  v_words_bonus integer;
  v_words_total integer;
  v_current_board_cleared boolean;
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

  v_current_words := coalesce(p_result->'words', '[]'::jsonb);
  if jsonb_typeof(v_current_words) <> 'array' or jsonb_array_length(v_current_words) > 5000 then
    raise exception 'The submitted word list is invalid';
  end if;
  v_current_board_cleared := coalesce((p_result->>'current_board_cleared')::boolean, false);

  select coalesce(jsonb_agg(word order by first_position), '[]'::jsonb)
  into v_words
  from (
    select distinct on (upper(item.word->>'word')) item.word, item.position as first_position
    from jsonb_array_elements(v_round.cleared_words || v_current_words)
      with ordinality as item(word, position)
    order by upper(item.word->>'word'), item.position
  ) unique_words;

  v_word_count := jsonb_array_length(v_words);
  select
    coalesce(sum((word->>'length_coins')::integer), 0),
    coalesce(sum((word->>'word_bonus_coins')::integer), 0),
    coalesce(sum((word->>'coins')::integer), 0)
  into v_words_length, v_words_bonus, v_words_total
  from jsonb_array_elements(v_words) as word;
  v_length_coins := v_words_length;
  v_word_bonus := v_word_count;
  v_five_word_bonus := (v_word_count / 5) * 5;
  v_full_board_bonus := case
    when v_round.cleared_board_count > 0 or v_current_board_cleared then 500
    else 0
  end;
  v_total := v_length_coins + v_word_bonus + v_five_word_bonus + v_full_board_bonus;

  if v_word_count > 10000 or v_word_bonus <> v_words_bonus
    or v_words_total <> v_length_coins + v_word_bonus then
    raise exception 'The submitted word rewards are inconsistent';
  end if;
  if (p_result->>'word_count')::integer <> v_word_count
    or (p_result->>'length_coins')::integer <> v_length_coins
    or (p_result->>'word_bonus_coins')::integer <> v_word_bonus
    or (p_result->>'five_word_bonus_coins')::integer <> v_five_word_bonus
    or (p_result->>'full_board_bonus_coins')::integer <> v_full_board_bonus
    or (p_result->>'coins')::integer <> v_total then
    raise exception 'The submitted reward totals are invalid';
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
        'five_word_bonus_coins', v_five_word_bonus,
        'full_board_bonus_coins', v_full_board_bonus,
        'cleared_boards', v_round.cleared_board_count + case when v_current_board_cleared then 1 else 0 end
      )
    );
  end if;
  select balance into v_balance from public.bf_wallets where user_id = p_user;
  v_settled_at := clock_timestamp();
  v_result := jsonb_build_object(
    'round_id', p_round,
    'word_count', v_word_count,
    'length_coins', v_length_coins,
    'word_bonus_coins', v_word_bonus,
    'five_word_bonus_coins', v_five_word_bonus,
    'full_board_bonus_coins', v_full_board_bonus,
    'coins', v_total,
    'balance', coalesce(v_balance, 0),
    'words', v_words,
    'settled_at', v_settled_at
  );
  update public.bf_word_rush_rounds
  set settled_at = v_settled_at, result = v_result
  where id = p_round and user_id = p_user;
  return v_result;
end;
$$;

revoke all on function public.bf_word_rush_advance(uuid, uuid, uuid, jsonb, text[]) from public, anon, authenticated;
grant execute on function public.bf_word_rush_advance(uuid, uuid, uuid, jsonb, text[]) to service_role;

commit;
