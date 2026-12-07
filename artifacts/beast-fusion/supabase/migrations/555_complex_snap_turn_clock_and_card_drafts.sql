begin;

alter table public.bf_complex_matches
  add column if not exists host_draft jsonb not null default '[]'::jsonb,
  add column if not exists guest_draft jsonb not null default '[]'::jsonb,
  add column if not exists host_timeout_streak integer not null default 0,
  add column if not exists guest_timeout_streak integer not null default 0,
  add column if not exists turn_deadline_at timestamptz;

alter table public.bf_complex_matches
  drop constraint if exists bf_complex_matches_host_timeout_streak_check,
  add constraint bf_complex_matches_host_timeout_streak_check check (host_timeout_streak >= 0),
  drop constraint if exists bf_complex_matches_guest_timeout_streak_check,
  add constraint bf_complex_matches_guest_timeout_streak_check check (guest_timeout_streak >= 0),
  drop constraint if exists bf_complex_matches_host_draft_array_check,
  add constraint bf_complex_matches_host_draft_array_check check (jsonb_typeof(host_draft) = 'array'),
  drop constraint if exists bf_complex_matches_guest_draft_array_check,
  add constraint bf_complex_matches_guest_draft_array_check check (jsonb_typeof(guest_draft) = 'array');

update public.bf_complex_matches
set turn_deadline_at = clock_timestamp() + interval '15 seconds'
where status = 'planning' and turn_deadline_at is null;

create or replace function public.bf_complex_match_start(p_user uuid, p_match uuid, p_state jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.bf_complex_matches
  set status = 'planning', state = p_state,
      host_draft = '[]'::jsonb, guest_draft = '[]'::jsonb,
      host_timeout_streak = 0, guest_timeout_streak = 0,
      turn_deadline_at = clock_timestamp() + interval '15 seconds',
      version = version + 1, updated_at = clock_timestamp()
  where id = p_match and status = 'setup_pending'
    and (host_user_id = p_user or guest_user_id = p_user)
    and ((guest_is_bot and guest_user_id is null) or (guest_user_id is not null and guest_deck_id is not null));
  return found;
end;
$$;

create or replace function public.bf_complex_match_save_draft(
  p_user uuid, p_match uuid, p_draft jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.bf_complex_matches;
begin
  if jsonb_typeof(p_draft) is distinct from 'array' then
    raise exception 'Save a valid set of card placements.';
  end if;
  if jsonb_array_length(p_draft) > 16 then
    raise exception 'Save a valid set of card placements.';
  end if;
  select * into v_match
  from public.bf_complex_matches
  where id = p_match
  for update;
  if not found or (
    v_match.host_user_id is distinct from p_user
    and v_match.guest_user_id is distinct from p_user
  ) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status <> 'planning' or v_match.turn_deadline_at is null
    or v_match.turn_deadline_at <= clock_timestamp() then
    raise exception 'The turn timer has expired. Refresh the match.';
  end if;
  if v_match.host_user_id = p_user then
    if v_match.host_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set host_draft = p_draft, updated_at = clock_timestamp()
    where id = p_match;
  else
    if v_match.guest_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set guest_draft = p_draft, updated_at = clock_timestamp()
    where id = p_match;
  end if;
  return true;
end;
$$;

create or replace function public.bf_complex_match_submit(
  p_user uuid, p_match uuid, p_version integer, p_plan jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.bf_complex_matches;
begin
  if jsonb_typeof(p_plan) is distinct from 'array' then
    raise exception 'Submit a valid turn plan.';
  end if;
  if jsonb_array_length(p_plan) > 16 then
    raise exception 'Submit a valid turn plan.';
  end if;
  select * into v_match from public.bf_complex_matches where id = p_match for update;
  if not found or (
    v_match.host_user_id is distinct from p_user
    and v_match.guest_user_id is distinct from p_user
  ) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.version <> p_version or v_match.status <> 'planning' then
    raise exception 'The match changed. Refresh before submitting.';
  end if;
  if v_match.turn_deadline_at is null or v_match.turn_deadline_at <= clock_timestamp() then
    raise exception 'The turn timer has expired. Refresh the match.';
  end if;

  if v_match.host_user_id = p_user then
    if v_match.host_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set host_plan = p_plan, host_draft = p_plan, host_timeout_streak = 0,
        updated_at = clock_timestamp()
    where id = p_match returning * into v_match;
  else
    if v_match.guest_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches
    set guest_plan = p_plan, guest_draft = p_plan, guest_timeout_streak = 0,
        updated_at = clock_timestamp()
    where id = p_match returning * into v_match;
  end if;

  if v_match.host_plan is not null and v_match.guest_plan is not null then
    update public.bf_complex_matches
    set status = 'resolving', turn_deadline_at = null,
        version = version + 1, updated_at = clock_timestamp()
    where id = p_match returning * into v_match;
  end if;
  return jsonb_build_object('status', v_match.status, 'version', v_match.version);
end;
$$;

create or replace function public.bf_complex_match_process_deadline(p_user uuid, p_match uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_host_missed boolean;
  v_guest_missed boolean;
  v_host_timeouts integer;
  v_guest_timeouts integer;
  v_host_forfeits boolean;
  v_guest_forfeits boolean;
  v_events jsonb;
  v_state jsonb;
  v_forfeiter uuid;
  v_winner_state uuid;
  v_winner_column uuid;
begin
  select * into v_match
  from public.bf_complex_matches
  where id = p_match
  for update;
  if not found or (
    v_match.host_user_id is distinct from p_user
    and v_match.guest_user_id is distinct from p_user
  ) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status <> 'planning' or v_match.turn_deadline_at is null
    or v_match.turn_deadline_at > clock_timestamp() then
    return false;
  end if;

  v_host_missed := v_match.host_plan is null;
  v_guest_missed := not v_match.guest_is_bot
    and v_match.guest_user_id is not null
    and v_match.guest_plan is null;
  if not v_host_missed and not v_guest_missed then return false; end if;

  v_host_timeouts := v_match.host_timeout_streak + case when v_host_missed then 1 else 0 end;
  v_guest_timeouts := v_match.guest_timeout_streak + case when v_guest_missed then 1 else 0 end;
  v_host_forfeits := v_host_missed and v_host_timeouts >= 2;
  v_guest_forfeits := v_guest_missed and v_guest_timeouts >= 2;
  v_events := case when jsonb_typeof(v_match.state->'events') = 'array'
    then v_match.state->'events' else '[]'::jsonb end;
  v_state := coalesce(v_match.state, '{}'::jsonb);

  if v_host_missed then
    v_events := v_events || jsonb_build_array(
      case when v_host_forfeits
        then 'Host timed out twice in a row and forfeited.'
        else 'Host timed out; their saved card placements were locked.' end
    );
  end if;
  if v_guest_missed then
    v_events := v_events || jsonb_build_array(
      case when v_guest_forfeits
        then 'Guest timed out twice in a row and forfeited.'
        else 'Guest timed out; their saved card placements were locked.' end
    );
  end if;

  if v_host_forfeits and v_guest_forfeits then
    v_events := v_events || jsonb_build_array('Both players forfeited on consecutive timeouts. The match is a draw.');
    v_state := jsonb_set(v_state, '{phase}', '"complete"'::jsonb, true);
    v_state := jsonb_set(v_state, '{winnerUserId}', 'null'::jsonb, true);
    v_state := jsonb_set(v_state, '{events}', v_events, true);
    update public.bf_complex_matches
    set status = 'complete', state = v_state, last_events = v_events,
        winner_user_id = null, host_plan = null, guest_plan = null,
        host_draft = '[]'::jsonb, guest_draft = '[]'::jsonb,
        host_timeout_streak = v_host_timeouts, guest_timeout_streak = v_guest_timeouts,
        turn_deadline_at = null, version = version + 1, updated_at = clock_timestamp()
    where id = p_match;
    perform public.bf_complex_settle_completed_match(p_match, null);
    return true;
  end if;

  if v_host_forfeits or v_guest_forfeits then
    v_forfeiter := case when v_host_forfeits then v_match.host_user_id else v_match.guest_user_id end;
    if v_host_forfeits and v_match.guest_is_bot then
      v_winner_state := '00000000-0000-4000-8000-000000000001'::uuid;
      v_winner_column := null;
    elsif v_host_forfeits then
      v_winner_state := v_match.guest_user_id;
      v_winner_column := v_match.guest_user_id;
    else
      v_winner_state := v_match.host_user_id;
      v_winner_column := v_match.host_user_id;
    end if;
    v_events := v_events || jsonb_build_array('The match ended by timeout forfeit.');
    v_state := jsonb_set(v_state, '{phase}', '"complete"'::jsonb, true);
    v_state := jsonb_set(v_state, '{winnerUserId}', to_jsonb(v_winner_state), true);
    v_state := jsonb_set(v_state, '{events}', v_events, true);
    update public.bf_complex_matches
    set status = 'forfeited', state = v_state, last_events = v_events,
        winner_user_id = v_winner_column, host_plan = null, guest_plan = null,
        host_draft = '[]'::jsonb, guest_draft = '[]'::jsonb,
        host_timeout_streak = v_host_timeouts, guest_timeout_streak = v_guest_timeouts,
        turn_deadline_at = null, version = version + 1, updated_at = clock_timestamp()
    where id = p_match;
    insert into public.bf_complex_mode_streaks (user_id)
    values (v_forfeiter) on conflict (user_id) do nothing;
    update public.bf_complex_mode_streaks
    set current_streak = 0, updated_at = clock_timestamp()
    where user_id = v_forfeiter;
    return true;
  end if;

  v_state := jsonb_set(v_state, '{events}', v_events, true);
  update public.bf_complex_matches
  set host_plan = case when v_host_missed then coalesce(host_draft, '[]'::jsonb) else host_plan end,
      guest_plan = case when v_guest_missed then coalesce(guest_draft, '[]'::jsonb) else guest_plan end,
      host_timeout_streak = v_host_timeouts, guest_timeout_streak = v_guest_timeouts,
      state = v_state, last_events = v_events,
      status = case when guest_is_bot then 'planning' else 'resolving' end,
      turn_deadline_at = null, version = version + 1, updated_at = clock_timestamp()
  where id = p_match;
  return true;
end;
$$;

create or replace function public.bf_complex_match_bot_submit(
  p_match uuid, p_version integer, p_plan jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if jsonb_typeof(p_plan) is distinct from 'array' then
    raise exception 'The bot turn plan is invalid.';
  end if;
  if jsonb_array_length(p_plan) > 16 then
    raise exception 'The bot turn plan is invalid.';
  end if;
  update public.bf_complex_matches
  set guest_plan = p_plan, status = 'resolving', turn_deadline_at = null,
      version = version + 1, updated_at = clock_timestamp()
  where id = p_match and guest_is_bot and status = 'planning'
    and version = p_version and host_plan is not null and guest_plan is null;
  return found;
end;
$$;

create or replace function public.bf_complex_match_commit_resolution(
  p_user uuid, p_match uuid, p_version integer, p_state jsonb, p_events jsonb, p_status text, p_winner uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_bot_won boolean := false;
begin
  if p_status not in ('planning', 'complete') or jsonb_typeof(p_events) <> 'array' then
    raise exception 'Invalid resolution result.';
  end if;
  select * into v_match from public.bf_complex_matches
  where id = p_match
  for update;
  if not found or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if p_status = 'complete' then
    if v_match.guest_is_bot then
      if p_winner is not null and p_winner <> v_match.host_user_id then
        raise exception 'Complex Mode bot match winner is invalid.';
      end if;
      v_bot_won := p_state->>'winnerUserId' = '00000000-0000-4000-8000-000000000001';
    elsif p_winner is not null and p_winner not in (v_match.host_user_id, v_match.guest_user_id) then
      raise exception 'Complex Mode winner is not a match participant.';
    end if;
  end if;
  update public.bf_complex_matches
  set state = p_state, last_events = p_events, status = p_status, winner_user_id = p_winner,
      host_plan = null, guest_plan = null, host_draft = '[]'::jsonb, guest_draft = '[]'::jsonb,
      turn_deadline_at = case when p_status = 'planning' then clock_timestamp() + interval '15 seconds' else null end,
      version = version + 1, updated_at = clock_timestamp()
  where id = p_match and version = p_version and status = 'resolving';
  if not found then return false; end if;

  if p_status = 'complete' then
    if v_match.guest_is_bot then
      perform public.bf_complex_match_bot_settle(p_match, v_bot_won);
    else
      perform public.bf_complex_settle_completed_match(p_match, p_winner);
    end if;
  end if;
  return true;
end;
$$;

create or replace function public.bf_complex_match_forfeit(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_state_winner uuid;
  v_column_winner uuid;
begin
  select * into v_match from public.bf_complex_matches where id = p_match for update;
  if not found or (v_match.host_user_id is distinct from p_user and v_match.guest_user_id is distinct from p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status in ('complete', 'forfeited') then raise exception 'This match is already over.'; end if;
  insert into public.bf_complex_mode_streaks (user_id) values (p_user) on conflict (user_id) do nothing;
  update public.bf_complex_mode_streaks
  set current_streak = 0, updated_at = clock_timestamp()
  where user_id = p_user;

  if v_match.guest_is_bot and p_user = v_match.host_user_id then
    v_state_winner := '00000000-0000-4000-8000-000000000001'::uuid;
    v_column_winner := null;
  else
    v_state_winner := case when v_match.host_user_id = p_user then v_match.guest_user_id else v_match.host_user_id end;
    v_column_winner := v_state_winner;
  end if;
  update public.bf_complex_matches
  set status = 'forfeited',
      state = case when state is null then null else jsonb_set(
        jsonb_set(state, '{phase}', '"complete"'::jsonb, true),
        '{winnerUserId}', to_jsonb(v_state_winner), true
      ) end,
      winner_user_id = v_column_winner,
      host_plan = null, guest_plan = null, host_draft = '[]'::jsonb, guest_draft = '[]'::jsonb,
      turn_deadline_at = null, version = version + 1, updated_at = clock_timestamp()
  where id = p_match returning * into v_match;
  return jsonb_build_object('status', v_match.status, 'winner_user_id', v_match.winner_user_id, 'version', v_match.version);
end;
$$;

revoke all on function public.bf_complex_match_save_draft(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.bf_complex_match_process_deadline(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_bot_submit(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.bf_complex_match_save_draft(uuid, uuid, jsonb) to service_role;
grant execute on function public.bf_complex_match_process_deadline(uuid, uuid) to service_role;
grant execute on function public.bf_complex_match_bot_submit(uuid, integer, jsonb) to service_role;

commit;
