begin;

create or replace function public.bf_complex_match_join_public(p_user uuid, p_match uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_request uuid;
begin
  if p_user is null or p_match is null or p_deck is null then
    raise exception 'Choose a valid public room and saved deck.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (
    select 1 from public.bf_complex_decks d
    where d.id = p_deck and d.owner_id = p_user and cardinality(d.card_ids) = 16
  ) then raise exception 'Save a valid 16-card deck before joining a room.'; end if;
  if exists (
    select 1 from public.bf_complex_matches m
    where (m.host_user_id = p_user or m.guest_user_id = p_user)
      and m.status not in ('complete', 'forfeited')
  ) then raise exception 'Finish or leave your current Complex Mode match first.'; end if;
  select r.id into v_request
  from public.bf_public_lobby_requests r
  where r.game = 'complex' and r.lobby_id = p_match
    and r.guest_user_id = p_user and r.deck_id = p_deck
    and r.status = 'accepted' and r.expires_at > clock_timestamp()
  for update;
  if v_request is null then raise exception 'Wait for the host to accept your room request first.'; end if;
  select * into v_match from public.bf_complex_matches m
  where m.id = p_match and m.is_public and m.status = 'waiting'
    and m.guest_user_id is null
  for update;
  if not found or v_match.host_user_id = p_user then raise exception 'This public room is no longer available.'; end if;
  update public.bf_complex_matches
  set guest_user_id = p_user, guest_deck_id = p_deck,
      status = 'setup_pending', version = version + 1, updated_at = clock_timestamp()
  where id = p_match
  returning * into v_match;
  delete from public.bf_public_lobby_requests where id = v_request;
  return jsonb_build_object(
    'id', v_match.id, 'code', v_match.room_code, 'status', v_match.status,
    'host_user_id', v_match.host_user_id, 'guest_user_id', v_match.guest_user_id,
    'is_public', v_match.is_public, 'version', v_match.version
  );
end;
$$;

create or replace function public.bf_online_action(p_action text, p_payload jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_room public.bf_rooms;
  v_result jsonb;
  v_request uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to play'; end if;
  if p_action = 'create_public_room' then
    v_result := public.bf_online_action_core('create_room', p_payload);
    update public.bf_rooms
    set kind = 'public', version = version + 1
    where id = (v_result->'room'->>'id')::uuid;
    return public.bf_online_state((v_result->'room'->>'id')::uuid);
  elsif p_action = 'join_public' then
    select * into v_room
    from public.bf_rooms
    where id = (p_payload->>'room_id')::uuid
      and kind in ('quick', 'public')
      and status = 'waiting'
      and expires_at > clock_timestamp();
    if v_room.id is null then raise exception 'This public room is no longer available'; end if;
    if v_room.kind = 'public' then
      select r.id into v_request
      from public.bf_public_lobby_requests r
      where r.game = 'arena' and r.lobby_id = v_room.id
        and r.guest_user_id = auth.uid()
        and r.deck_id = (p_payload->>'deck_id')::uuid
        and r.status = 'accepted'
        and r.expires_at > clock_timestamp()
      for update;
      if v_request is null then raise exception 'Wait for the host to accept your room request first.'; end if;
    end if;
    v_result := public.bf_online_action_core(
      'join',
      jsonb_build_object('code', v_room.code, 'deck_id', p_payload->>'deck_id')
    );
    if v_request is not null then
      delete from public.bf_public_lobby_requests where id = v_request;
    end if;
    return v_result;
  end if;
  return public.bf_online_action_core(p_action, p_payload);
end;
$$;

commit;
