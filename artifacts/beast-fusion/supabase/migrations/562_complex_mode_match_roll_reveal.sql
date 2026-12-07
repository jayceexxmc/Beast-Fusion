begin;

alter table public.bf_complex_matches
  add column if not exists reveal_deadline_at timestamptz,
  add column if not exists host_reveal_ready boolean not null default false,
  add column if not exists guest_reveal_ready boolean not null default false;

do $$
declare
  v_definition text;
  v_anchor text;
  v_replacement text;
begin
  v_definition := pg_get_functiondef('public.bf_complex_match_start(uuid,uuid,jsonb)'::regprocedure);
  v_anchor := 'turn_deadline_at = case when guest_is_bot then null else clock_timestamp() + interval ''60 seconds'' end,';
  if position(v_anchor in v_definition) = 0 then
    if position('reveal_deadline_at = clock_timestamp()' in v_definition) > 0 then
      return;
    end if;
    raise exception 'Could not find the verified Complex Mode match-start timer clause.';
  end if;
  v_replacement := 'turn_deadline_at = null,' || chr(10)
    || '      reveal_deadline_at = clock_timestamp() + interval ''40 seconds'',' || chr(10)
    || '      host_reveal_ready = false,' || chr(10)
    || '      guest_reveal_ready = guest_is_bot,';
  execute replace(v_definition, v_anchor, v_replacement);

  v_definition := pg_get_functiondef('public.bf_complex_match_commit_resolution(uuid,uuid,integer,jsonb,jsonb,text,uuid)'::regprocedure);
  v_anchor := 'turn_deadline_at = case when p_status = ''planning'' and not v_match.guest_is_bot then clock_timestamp() + interval ''60 seconds'' else null end,';
  if position(v_anchor in v_definition) = 0 then
    if position('reveal_deadline_at = null' in v_definition) > 0 then
      return;
    end if;
    raise exception 'Could not find the verified Complex Mode resolution timer clause.';
  end if;
  v_replacement := v_anchor || chr(10) || '      reveal_deadline_at = null,';
  execute replace(v_definition, v_anchor, v_replacement);
end;
$$;

create or replace function public.bf_complex_match_finish_reveal(
  p_user uuid,
  p_match uuid,
  p_first_reveal_user uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_state jsonb;
  v_host_ready boolean;
  v_guest_ready boolean;
  v_first_reveal_user uuid;
begin
  if p_user is null or p_match is null then
    raise exception 'Choose a valid Complex Mode match.';
  end if;

  select * into v_match
  from public.bf_complex_matches
  where id = p_match
    and (host_user_id = p_user or guest_user_id = p_user)
  for update;
  if not found then raise exception 'Complex Mode match not found.'; end if;

  if v_match.status <> 'planning' or v_match.reveal_deadline_at is null then
    return jsonb_build_object('active', false, 'ready', true);
  end if;
  if v_match.state is null or coalesce((v_match.state->>'turn')::integer, 0) <> 1 then
    raise exception 'The opening card reveal is no longer available.';
  end if;

  v_state := v_match.state;
  v_first_reveal_user := nullif(v_state->>'firstRevealPlayerId', '')::uuid;
  if p_first_reveal_user is not null then
    if p_first_reveal_user not in (v_match.host_user_id, coalesce(v_match.guest_user_id, '00000000-0000-4000-8000-000000000001'::uuid)) then
      raise exception 'Choose one of the players in this match.';
    end if;
    if (v_state->>'revealOrderChooserId') is distinct from p_user::text then
      raise exception 'Only the coin-toss winner can choose the reveal order.';
    end if;
    v_first_reveal_user := p_first_reveal_user;
    v_state := jsonb_set(v_state, '{firstRevealPlayerId}', to_jsonb(p_first_reveal_user::text), true);
  end if;

  v_host_ready := v_match.host_reveal_ready or p_user = v_match.host_user_id;
  v_guest_ready := v_match.guest_reveal_ready or p_user = v_match.guest_user_id;
  if v_match.reveal_deadline_at <= clock_timestamp() then
    v_host_ready := true;
    v_guest_ready := true;
  end if;

  if v_host_ready and v_guest_ready then
    update public.bf_complex_matches
    set state = v_state,
        host_reveal_ready = true,
        guest_reveal_ready = true,
        reveal_deadline_at = null,
        turn_deadline_at = case when guest_is_bot then null else clock_timestamp() + interval '60 seconds' end,
        version = version + 1,
        updated_at = clock_timestamp()
    where id = p_match;
    return jsonb_build_object(
      'active', false,
      'first_reveal_user_id', v_first_reveal_user,
      'chooser_user_id', nullif(v_state->>'revealOrderChooserId', '')::uuid
    );
  end if;

  update public.bf_complex_matches
  set state = v_state,
      host_reveal_ready = v_host_ready,
      guest_reveal_ready = v_guest_ready,
      version = version + 1,
      updated_at = clock_timestamp()
  where id = p_match;

  return jsonb_build_object(
    'active', true,
    'first_reveal_user_id', v_first_reveal_user,
    'chooser_user_id', nullif(v_state->>'revealOrderChooserId', '')::uuid
  );
end;
$$;

revoke all on function public.bf_complex_match_finish_reveal(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.bf_complex_match_finish_reveal(uuid, uuid, uuid)
  to service_role;

commit;
