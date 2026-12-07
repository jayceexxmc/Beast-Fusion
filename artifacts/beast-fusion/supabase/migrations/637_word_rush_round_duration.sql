begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.bf_word_rush_rounds
  drop constraint if exists bf_word_rush_rounds_duration_seconds_check;
alter table public.bf_word_rush_rounds
  add constraint bf_word_rush_rounds_duration_seconds_check
  check (duration_seconds in (60, 90, 120, 150));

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
  v_duration := case p_grid_size when 4 then 60 when 5 then 90 else 120 end;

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

commit;
