begin;

alter table public.bf_complex_matches
  add column if not exists is_public boolean not null default false,
  add column if not exists guest_is_bot boolean not null default false;

create index if not exists bf_complex_public_waiting_idx
  on public.bf_complex_matches (created_at desc)
  where is_public and status = 'waiting' and not guest_is_bot;

create table if not exists public.bf_public_lobby_requests (
  id uuid primary key default gen_random_uuid(),
  game text not null check (game in ('arena', 'complex')),
  lobby_id uuid not null,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  guest_user_id uuid not null references auth.users(id) on delete cascade,
  deck_id uuid not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  accepted_at timestamptz,
  responded_at timestamptz,
  check (host_user_id <> guest_user_id)
);
create unique index if not exists bf_public_lobby_requests_one_per_lobby
  on public.bf_public_lobby_requests (game, lobby_id)
  where status in ('pending', 'accepted');
create unique index if not exists bf_public_lobby_requests_one_outgoing_per_player
  on public.bf_public_lobby_requests (guest_user_id)
  where status in ('pending', 'accepted');
create index if not exists bf_public_lobby_requests_host_pending
  on public.bf_public_lobby_requests (host_user_id, created_at desc)
  where status = 'pending';
alter table public.bf_public_lobby_requests enable row level security;
revoke all on public.bf_public_lobby_requests from public, anon, authenticated;
grant all on public.bf_public_lobby_requests to service_role;

create or replace function public.bf_public_lobby_expire_due()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.bf_public_lobby_requests;
begin
  for v_request in
    select *
    from public.bf_public_lobby_requests
    where status in ('pending', 'accepted')
      and expires_at <= clock_timestamp()
    order by expires_at
    for update skip locked
  loop
    if v_request.game = 'arena' and exists (
      select 1 from public.bf_seats
      where room_id = v_request.lobby_id and user_id = v_request.guest_user_id
    ) then
      delete from public.bf_public_lobby_requests where id = v_request.id;
      continue;
    elsif v_request.game = 'complex' and exists (
      select 1 from public.bf_complex_matches
      where id = v_request.lobby_id and guest_user_id = v_request.guest_user_id
    ) then
      delete from public.bf_public_lobby_requests where id = v_request.id;
      continue;
    end if;

    update public.bf_public_lobby_requests
    set status = 'expired', responded_at = clock_timestamp()
    where id = v_request.id;

    if v_request.game = 'arena' then
      update public.bf_rooms
      set status = 'closed', version = version + 1
      where id = v_request.lobby_id and host_id = v_request.host_user_id
        and kind = 'public' and status = 'waiting';
      update public.bf_invites set revoked = true where room_id = v_request.lobby_id;
      delete from public.bf_activity where room_id = v_request.lobby_id;
      delete from public.bf_queue where room_id = v_request.lobby_id;
    else
      delete from public.bf_complex_matches
      where id = v_request.lobby_id
        and host_user_id = v_request.host_user_id
        and is_public
        and status = 'waiting'
        and guest_user_id is null;
    end if;
  end loop;
end;
$$;

create or replace function public.bf_public_lobby_join_request(
  p_game text,
  p_lobby uuid,
  p_deck uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_host uuid;
  v_request public.bf_public_lobby_requests;
begin
  if v_user is null then raise exception 'Sign in to request a room.'; end if;
  if p_game not in ('arena', 'complex') or p_lobby is null or p_deck is null then
    raise exception 'Choose a public room and a saved deck.';
  end if;
  perform public.bf_public_lobby_expire_due();

  if p_game = 'arena' then
    select r.host_id into v_host
    from public.bf_rooms r
    where r.id = p_lobby and r.kind = 'public' and r.status = 'waiting'
      and r.expires_at > clock_timestamp()
      and (select count(*) from public.bf_seats s where s.room_id = r.id) < public.bf_capacity(r.mode)
    for update of r;
    if v_host is null then raise exception 'This public Arena room is no longer available.'; end if;
    update public.bf_rooms set auto_fill = false, fill_at = null, version = version + 1
    where id = p_lobby and auto_fill;
    if not exists (
      select 1 from public.bf_decks d
      where d.id = p_deck and d.owner_id = v_user and cardinality(d.card_ids) = 12
    ) then raise exception 'Choose a valid saved 12-card Arena deck.'; end if;
    if exists (
      select 1 from public.bf_seats s join public.bf_rooms r on r.id = s.room_id
      where s.user_id = v_user and r.status in ('waiting', 'active')
    ) then raise exception 'Leave your current Arena room before requesting another.';
    end if;
  else
    select m.host_user_id into v_host
    from public.bf_complex_matches m
    where m.id = p_lobby and m.is_public and m.status = 'waiting'
      and m.guest_user_id is null
    for update of m;
    if v_host is null then raise exception 'This public Complex Mode room is no longer available.'; end if;
    if not exists (
      select 1 from public.bf_complex_decks d
      where d.id = p_deck and d.owner_id = v_user and cardinality(d.card_ids) = 16
    ) then raise exception 'Choose a valid saved 16-card Complex Mode deck.'; end if;
    if exists (
      select 1 from public.bf_complex_matches m
      where (m.host_user_id = v_user or m.guest_user_id = v_user)
        and m.status not in ('complete', 'forfeited')
    ) then raise exception 'Finish your current Complex Mode match before requesting another.';
    end if;
  end if;
  if v_host = v_user then raise exception 'You cannot request your own room.'; end if;
  if exists (
    select 1 from public.bf_public_lobby_requests r
    where (r.host_user_id = v_user or r.guest_user_id = v_user)
      and r.status in ('pending', 'accepted')
  ) then raise exception 'Resolve your current public-room request first.';
  end if;

  insert into public.bf_public_lobby_requests (
    game, lobby_id, host_user_id, guest_user_id, deck_id, expires_at
  ) values (
    p_game, p_lobby, v_host, v_user, p_deck, clock_timestamp() + interval '30 seconds'
  )
  returning * into v_request;

  return jsonb_build_object(
    'id', v_request.id,
    'game', v_request.game,
    'lobby_id', v_request.lobby_id,
    'status', v_request.status,
    'expires_at', v_request.expires_at
  );
end;
$$;

create or replace function public.bf_public_lobby_request_respond(
  p_request uuid,
  p_response text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_request public.bf_public_lobby_requests;
begin
  if v_user is null then raise exception 'Sign in to respond to a room request.'; end if;
  if p_response not in ('accept', 'decline', 'cancel') then
    raise exception 'Choose accept, decline, or cancel.';
  end if;
  perform public.bf_public_lobby_expire_due();
  select * into v_request
  from public.bf_public_lobby_requests
  where id = p_request
  for update;
  if not found then raise exception 'This room request is no longer available.'; end if;

  if p_response = 'cancel' then
    if v_request.guest_user_id <> v_user or v_request.status not in ('pending', 'accepted') then
      raise exception 'Only the waiting player can cancel this request.';
    end if;
    update public.bf_public_lobby_requests
    set status = 'cancelled', responded_at = clock_timestamp()
    where id = v_request.id
    returning * into v_request;
  else
    if v_request.host_user_id <> v_user or v_request.status <> 'pending'
      or v_request.expires_at <= clock_timestamp() then
      raise exception 'This room request has expired.';
    end if;
    if p_response = 'accept' then
      update public.bf_public_lobby_requests
      set status = 'accepted',
          expires_at = '9999-12-31 23:59:59+00'::timestamptz,
          accepted_at = clock_timestamp(),
          responded_at = clock_timestamp()
      where id = v_request.id
      returning * into v_request;
    else
      update public.bf_public_lobby_requests
      set status = 'declined', responded_at = clock_timestamp()
      where id = v_request.id
      returning * into v_request;
      if v_request.game = 'arena' then
        update public.bf_rooms
        set status = 'closed', version = version + 1
        where id = v_request.lobby_id and host_id = v_request.host_user_id
          and kind = 'public' and status = 'waiting';
        update public.bf_invites set revoked = true where room_id = v_request.lobby_id;
        delete from public.bf_activity where room_id = v_request.lobby_id;
        delete from public.bf_queue where room_id = v_request.lobby_id;
      else
        delete from public.bf_complex_matches
        where id = v_request.lobby_id
          and host_user_id = v_request.host_user_id
          and is_public
          and status = 'waiting'
          and guest_user_id is null;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_request.id,
    'game', v_request.game,
    'lobby_id', v_request.lobby_id,
    'status', v_request.status,
    'expires_at', v_request.expires_at
  );
end;
$$;

create or replace function public.bf_public_lobby_request_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_incoming jsonb;
  v_outgoing jsonb;
  v_result jsonb;
begin
  if v_user is null then raise exception 'Sign in to check room requests.'; end if;
  perform public.bf_public_lobby_expire_due();

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'game', r.game, 'lobby_id', r.lobby_id,
    'guest_user_id', r.guest_user_id, 'guest_name', p.username,
    'guest_avatar_url', p.avatar_url, 'guest_avatar_border', p.avatar_border,
    'guest_avatar_hat', p.avatar_hat, 'expires_at', r.expires_at
  ) order by r.created_at), '[]'::jsonb)
  into v_incoming
  from public.bf_public_lobby_requests r
  join public.profiles p on p.id = r.guest_user_id
  where r.host_user_id = v_user and r.status = 'pending'
    and r.expires_at > clock_timestamp();

  select jsonb_build_object(
    'id', r.id, 'game', r.game, 'lobby_id', r.lobby_id, 'status', r.status,
    'deck_id', r.deck_id, 'accepted_at', r.accepted_at,
    'host_user_id', r.host_user_id, 'host_name', p.username,
    'host_avatar_url', p.avatar_url, 'host_avatar_border', p.avatar_border,
    'host_avatar_hat', p.avatar_hat, 'expires_at', r.expires_at
  )
  into v_outgoing
  from public.bf_public_lobby_requests r
  join public.profiles p on p.id = r.host_user_id
  where r.guest_user_id = v_user
    and (r.status in ('pending', 'accepted')
      or (r.status in ('declined', 'expired', 'cancelled') and r.responded_at > clock_timestamp() - interval '10 minutes'))
  order by r.created_at desc
  limit 1;

  select jsonb_build_object(
    'id', r.id, 'game', r.game, 'lobby_id', r.lobby_id, 'status', r.status,
    'accepted_at', r.accepted_at,
    'guest_user_id', r.guest_user_id, 'guest_name', p.username,
    'guest_avatar_url', p.avatar_url, 'guest_avatar_border', p.avatar_border,
    'guest_avatar_hat', p.avatar_hat, 'responded_at', r.responded_at
  )
  into v_result
  from public.bf_public_lobby_requests r
  join public.profiles p on p.id = r.guest_user_id
  where r.host_user_id = v_user and r.status in ('declined', 'expired')
    and r.responded_at > clock_timestamp() - interval '10 minutes'
  order by r.responded_at desc
  limit 1;

  return jsonb_build_object(
    'incoming', v_incoming,
    'outgoing', v_outgoing,
    'host_result', v_result
  );
end;
$$;

create or replace function public.bf_public_lobby_request_ack(p_request uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to clear a room request.'; end if;
  delete from public.bf_public_lobby_requests r
  where r.id = p_request
    and (
      (r.guest_user_id = auth.uid() and r.status in ('accepted', 'declined', 'expired', 'cancelled'))
      or (r.host_user_id = auth.uid() and r.status in ('declined', 'expired'))
    );
  return found;
end;
$$;

create or replace function public.bf_public_lobby_request_joined(p_request uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to enter this room.'; end if;
  delete from public.bf_public_lobby_requests
  where id = p_request and guest_user_id = auth.uid() and status = 'accepted';
  return found;
end;
$$;

alter function public.bf_public_lobbies(text) rename to bf_public_lobbies_before_waiting;

create or replace function public.bf_public_lobbies(p_game text default null)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_game = 'complex' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'game', 'complex', 'kind', 'public', 'mode', 'complex',
        'capacity', 2, 'host_name', p.username, 'players', 1, 'bots', 0,
        'open_seats', 1, 'difficulty', null, 'created_at', m.created_at,
        'fill_at', null, 'ranked', false
      ) order by m.created_at)
      from public.bf_complex_matches m
      join public.profiles p on p.id = m.host_user_id
      where m.is_public and m.status = 'waiting' and m.guest_user_id is null
        and not exists (
          select 1 from public.bf_public_lobby_requests r
          where r.game = 'complex' and r.lobby_id = m.id
            and r.status in ('pending', 'accepted') and r.expires_at > clock_timestamp()
        )
    ), '[]'::jsonb)
    else coalesce((
      select jsonb_agg(room order by room->>'created_at')
      from jsonb_array_elements(public.bf_public_lobbies_before_waiting(p_game)) room
      where not exists (
        select 1 from public.bf_public_lobby_requests r
        where r.game = 'arena' and r.lobby_id = (room->>'id')::uuid
          and r.status in ('pending', 'accepted') and r.expires_at > clock_timestamp()
      )
    ), '[]'::jsonb)
  end
$$;

create or replace function public.bf_complex_match_create_bot(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
  v_match public.bf_complex_matches;
begin
  if p_user is null or p_deck is null then raise exception 'Choose a saved Complex Mode deck.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (
    select 1 from public.bf_complex_decks d
    where d.id = p_deck and d.owner_id = p_user and cardinality(d.card_ids) = 16
  ) then raise exception 'Save a valid 16-card deck before creating a match.'; end if;
  if exists (
    select 1 from public.bf_complex_matches m
    where (m.host_user_id = p_user or m.guest_user_id = p_user)
      and m.status not in ('complete', 'forfeited')
  ) then raise exception 'Finish or leave your current Complex Mode match first.'; end if;

  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.bf_complex_matches m where m.room_code = v_code);
  end loop;

  insert into public.bf_complex_matches (
    room_code, host_user_id, host_deck_id, guest_is_bot, status
  ) values (v_code, p_user, p_deck, true, 'setup_pending')
  returning * into v_match;

  return jsonb_build_object(
    'id', v_match.id, 'code', v_match.room_code, 'status', v_match.status,
    'host_user_id', v_match.host_user_id, 'guest_user_id', v_match.guest_user_id,
    'guest_is_bot', v_match.guest_is_bot, 'version', v_match.version
  );
end;
$$;

create or replace function public.bf_complex_match_create_public(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
  v_match public.bf_complex_matches;
begin
  if p_user is null or p_deck is null then raise exception 'Choose a saved Complex Mode deck.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (
    select 1 from public.bf_complex_decks d
    where d.id = p_deck and d.owner_id = p_user and cardinality(d.card_ids) = 16
  ) then raise exception 'Save a valid 16-card deck before creating a room.'; end if;
  if exists (
    select 1 from public.bf_complex_matches m
    where (m.host_user_id = p_user or m.guest_user_id = p_user)
      and m.status not in ('complete', 'forfeited')
  ) then raise exception 'Finish or leave your current Complex Mode match first.'; end if;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.bf_complex_matches m where m.room_code = v_code);
  end loop;
  insert into public.bf_complex_matches (
    room_code, host_user_id, host_deck_id, is_public
  ) values (v_code, p_user, p_deck, true)
  returning * into v_match;
  return jsonb_build_object(
    'id', v_match.id, 'code', v_match.room_code, 'status', v_match.status,
    'host_user_id', v_match.host_user_id, 'guest_user_id', v_match.guest_user_id,
    'is_public', v_match.is_public, 'version', v_match.version
  );
end;
$$;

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

create or replace function public.bf_complex_match_bot_cards(p_user uuid, p_seed uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_card record;
  v_cards jsonb := '[]'::jsonb;
  v_rarity_counts jsonb := '{}'::jsonb;
  v_ability_counts jsonb := '{}'::jsonb;
  v_rarity text;
  v_ability text;
  v_rarity_count integer;
  v_ability_count integer;
  v_count integer := 0;
begin
  for v_card in
    select c.id, c.name, c.rarity, c.element, c.secondary_element,
      c.tertiary_element, c.complex_ability_id
    from public.cards c
    where c.owner_id = p_user and c.copies > 0 and c.complex_ability_id is not null
    order by md5(c.id::text || coalesce(p_seed::text, ''))
  loop
    v_rarity := lower(v_card.rarity);
    v_ability := v_card.complex_ability_id;
    v_rarity_count := coalesce((v_rarity_counts->>v_rarity)::integer, 0);
    v_ability_count := coalesce((v_ability_counts->>v_ability)::integer, 0);
    if v_rarity_count >= 4 then continue; end if;
    if v_rarity_count = 3 and exists (
      select 1 from jsonb_each_text(v_rarity_counts) counts
      where counts.value::integer >= 4
    ) then continue; end if;
    if v_ability in ('mimicry', 'zombificate', 'eco_builder', 'geyser')
      and v_ability_count >= 1 then continue; end if;

    v_cards := v_cards || jsonb_build_array(jsonb_build_object(
      'cardId', v_card.id::text,
      'name', v_card.name,
      'rarity', v_rarity,
      'elements', to_jsonb(array_remove(array[
        initcap(lower(v_card.element)),
        initcap(lower(v_card.secondary_element)),
        initcap(lower(v_card.tertiary_element))
      ], null)),
      'abilityId', v_ability
    ));
    v_rarity_counts := jsonb_set(v_rarity_counts, array[v_rarity], to_jsonb(v_rarity_count + 1), true);
    v_ability_counts := jsonb_set(v_ability_counts, array[v_ability], to_jsonb(v_ability_count + 1), true);
    v_count := v_count + 1;
    exit when v_count = 16;
  end loop;
  if v_count <> 16 then
    raise exception 'Your collection needs 16 eligible cards for a legal bot deck.';
  end if;
  return v_cards;
end;
$$;

create or replace function public.bf_complex_match_start(p_user uuid, p_match uuid, p_state jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.bf_complex_matches
  set status = 'planning', state = p_state, version = version + 1, updated_at = now()
  where id = p_match and status = 'setup_pending'
    and (host_user_id = p_user or guest_user_id = p_user)
    and ((guest_is_bot and guest_user_id is null) or (guest_user_id is not null and guest_deck_id is not null));
  return found;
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
  if jsonb_typeof(p_plan) <> 'array' or jsonb_array_length(p_plan) > 16 then
    raise exception 'The bot turn plan is invalid.';
  end if;
  update public.bf_complex_matches
  set guest_plan = p_plan, status = 'resolving', version = version + 1, updated_at = clock_timestamp()
  where id = p_match and guest_is_bot and status = 'planning'
    and version = p_version and host_plan is not null and guest_plan is null;
  return found;
end;
$$;

create or replace function public.bf_complex_match_bot_settle(p_match uuid, p_bot_won boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_week_start date;
  v_streak integer := 0;
  v_base_bonus integer := 0;
  v_awarded_bonus integer := 0;
  v_weekend_multiplier integer := 1;
  v_outcome text;
begin
  select * into v_match from public.bf_complex_matches where id = p_match for update;
  if not found or v_match.status <> 'complete' or not v_match.guest_is_bot then
    raise exception 'Complex Mode bot match is not complete.';
  end if;
  if exists (select 1 from public.bf_complex_match_rewards where match_id = p_match) then return; end if;

  insert into public.bf_complex_mode_streaks (user_id)
  values (v_match.host_user_id)
  on conflict (user_id) do nothing;
  perform 1 from public.bf_complex_mode_streaks
  where user_id = v_match.host_user_id
  for update;

  if p_bot_won then
    v_outcome := 'loss';
    update public.bf_complex_mode_streaks
    set current_streak = 0, updated_at = clock_timestamp()
    where user_id = v_match.host_user_id;
  elsif v_match.winner_user_id = v_match.host_user_id then
    v_outcome := 'win';
    update public.bf_complex_mode_streaks
    set current_streak = current_streak + 1,
        best_streak = greatest(best_streak, current_streak + 1),
        updated_at = clock_timestamp()
    where user_id = v_match.host_user_id
    returning current_streak into v_streak;
    v_week_start := public.bf_ranked_week_start(v_match.updated_at);
    insert into public.bf_complex_weekly_wins (user_id, week_start, wins)
    values (v_match.host_user_id, v_week_start, 1)
    on conflict (user_id, week_start) do update
      set wins = public.bf_complex_weekly_wins.wins + 1,
          updated_at = clock_timestamp();
    v_base_bonus := v_streak * 5;
    v_weekend_multiplier := case
      when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
      else 1
    end;
    v_awarded_bonus := v_base_bonus * v_weekend_multiplier;
    perform public.bf_credit_coins(
      v_match.host_user_id,
      'complex-streak:' || p_match::text,
      'match',
      v_awarded_bonus::bigint,
      jsonb_build_object(
        'mode', 'complex', 'match_id', p_match, 'outcome', 'win',
        'win_streak', v_streak, 'streak_bonus', v_base_bonus,
        'fixed_coin_reward', true, 'base_coin_reward', v_base_bonus,
        'weekend_reward_multiplier', v_weekend_multiplier
      )
    );
  else
    v_outcome := 'draw';
    update public.bf_complex_mode_streaks
    set current_streak = 0, updated_at = clock_timestamp()
    where user_id = v_match.host_user_id;
  end if;

  insert into public.bf_complex_match_rewards (
    match_id, user_id, outcome, current_streak, base_streak_bonus, streak_bonus, weekend_multiplier
  ) values (
    p_match, v_match.host_user_id, v_outcome, v_streak, v_base_bonus, v_awarded_bonus, v_weekend_multiplier
  );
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
  if not found or (v_match.host_user_id <> p_user and v_match.guest_user_id <> p_user) then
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
      host_plan = null, guest_plan = null, version = version + 1, updated_at = now()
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
  select * into v_match from public.bf_complex_matches m where m.id = p_match for update;
  if not found or (v_match.host_user_id <> p_user and v_match.guest_user_id <> p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status in ('complete', 'forfeited') then raise exception 'This match is already over.'; end if;
  insert into public.bf_complex_mode_streaks (user_id)
  values (p_user)
  on conflict (user_id) do nothing;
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
      host_plan = null, guest_plan = null, version = version + 1, updated_at = now()
  where id = p_match
  returning * into v_match;
  return jsonb_build_object('status', v_match.status, 'winner_user_id', v_match.winner_user_id, 'version', v_match.version);
end;
$$;

create or replace function public.bf_complex_match_current(p_user uuid)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', m.id, 'code', m.room_code, 'status', m.status,
    'host_user_id', m.host_user_id, 'guest_user_id', m.guest_user_id,
    'guest_is_bot', m.guest_is_bot, 'is_public', m.is_public,
    'version', m.version, 'updated_at', m.updated_at
  )
  from public.bf_complex_matches m
  where (m.host_user_id = p_user or m.guest_user_id = p_user)
    and m.status not in ('complete', 'forfeited')
  order by m.updated_at desc
  limit 1
$$;

revoke all on function public.bf_public_lobby_expire_due() from public, anon, authenticated;
revoke all on function public.bf_public_lobby_join_request(text, uuid, uuid),
  public.bf_public_lobby_request_respond(uuid, text),
  public.bf_public_lobby_request_state(),
  public.bf_public_lobby_request_ack(uuid),
  public.bf_public_lobby_request_joined(uuid),
  public.bf_public_lobbies(text)
  from public, anon;
grant execute on function public.bf_public_lobby_join_request(text, uuid, uuid),
  public.bf_public_lobby_request_respond(uuid, text),
  public.bf_public_lobby_request_state(),
  public.bf_public_lobby_request_ack(uuid),
  public.bf_public_lobby_request_joined(uuid),
  public.bf_public_lobbies(text)
  to authenticated;

revoke all on function public.bf_complex_match_create_bot(uuid, uuid),
  public.bf_complex_match_create_public(uuid, uuid),
  public.bf_complex_match_join_public(uuid, uuid, uuid),
  public.bf_complex_match_bot_cards(uuid, uuid),
  public.bf_complex_match_bot_submit(uuid, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.bf_complex_match_create_bot(uuid, uuid),
  public.bf_complex_match_create_public(uuid, uuid),
  public.bf_complex_match_join_public(uuid, uuid, uuid),
  public.bf_complex_match_bot_cards(uuid, uuid),
  public.bf_complex_match_bot_submit(uuid, integer, jsonb)
  to service_role;
revoke all on function public.bf_complex_match_bot_settle(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.bf_complex_match_bot_settle(uuid, boolean)
  to service_role;

commit;
