create table if not exists public.bf_complex_matches (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  host_user_id uuid not null references auth.users(id) on delete cascade,
  guest_user_id uuid references auth.users(id) on delete set null,
  host_deck_id uuid not null references public.bf_complex_decks(id) on delete restrict,
  guest_deck_id uuid references public.bf_complex_decks(id) on delete restrict,
  status text not null default 'waiting'
    check (status in ('waiting', 'setup_pending', 'planning', 'resolving', 'complete', 'forfeited')),
  state jsonb,
  host_plan jsonb,
  guest_plan jsonb,
  winner_user_id uuid references auth.users(id) on delete set null,
  last_events jsonb not null default '[]'::jsonb,
  version integer not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bf_complex_matches_host_active_idx
  on public.bf_complex_matches(host_user_id, updated_at desc)
  where status not in ('complete', 'forfeited');
create index if not exists bf_complex_matches_guest_active_idx
  on public.bf_complex_matches(guest_user_id, updated_at desc)
  where status not in ('complete', 'forfeited');

alter table public.bf_complex_matches enable row level security;
revoke all on public.bf_complex_matches from anon, authenticated;
grant all on public.bf_complex_matches to service_role;

create or replace function public.bf_complex_match_create(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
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

  insert into public.bf_complex_matches (room_code, host_user_id, host_deck_id)
  values (v_code, p_user, p_deck)
  returning * into v_match;

  return jsonb_build_object(
    'id', v_match.id, 'code', v_match.room_code, 'status', v_match.status,
    'host_user_id', v_match.host_user_id, 'guest_user_id', v_match.guest_user_id,
    'version', v_match.version
  );
end;
$$;

create or replace function public.bf_complex_match_deck_cards(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_cards jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'cardId', c.id::text, 'name', c.name, 'rarity', lower(c.rarity),
    'elements', to_jsonb(array_remove(array[initcap(lower(c.element)), initcap(lower(c.secondary_element)), initcap(lower(c.tertiary_element))], null)),
    'abilityId', c.complex_ability_id
  ) order by selected.ordinality)
  into v_cards
  from public.bf_complex_decks d
  cross join lateral unnest(d.card_ids) with ordinality as selected(card_id, ordinality)
  join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
  where d.id = p_deck and d.owner_id = p_user;
  if jsonb_array_length(coalesce(v_cards, '[]'::jsonb)) <> 16 then
    raise exception 'This saved deck is no longer valid. Rebuild it before using it.';
  end if;
  return v_cards;
end;
$$;

create or replace function public.bf_complex_match_join(p_user uuid, p_code text, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.bf_complex_matches;
begin
  if p_user is null or p_deck is null then raise exception 'Choose a saved Complex Mode deck.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if not exists (
    select 1 from public.bf_complex_decks d
    where d.id = p_deck and d.owner_id = p_user and cardinality(d.card_ids) = 16
  ) then raise exception 'Save a valid 16-card deck before joining a match.'; end if;
  if exists (
    select 1 from public.bf_complex_matches m
    where (m.host_user_id = p_user or m.guest_user_id = p_user)
      and m.status not in ('complete', 'forfeited')
  ) then raise exception 'Finish or leave your current Complex Mode match first.'; end if;

  select * into v_match
  from public.bf_complex_matches m
  where m.room_code = upper(trim(p_code))
  for update;
  if not found or v_match.status <> 'waiting' then raise exception 'That match code is unavailable.'; end if;
  if v_match.host_user_id = p_user then raise exception 'Join with a different player account.'; end if;

  update public.bf_complex_matches
  set guest_user_id = p_user, guest_deck_id = p_deck, status = 'setup_pending',
      version = version + 1, updated_at = now()
  where id = v_match.id
  returning * into v_match;

  return jsonb_build_object(
    'id', v_match.id, 'code', v_match.room_code, 'status', v_match.status,
    'host_user_id', v_match.host_user_id, 'guest_user_id', v_match.guest_user_id,
    'version', v_match.version
  );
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
    'version', m.version, 'updated_at', m.updated_at
  )
  from public.bf_complex_matches m
  where (m.host_user_id = p_user or m.guest_user_id = p_user)
    and m.status not in ('complete', 'forfeited')
  order by m.updated_at desc
  limit 1
$$;

create or replace function public.bf_complex_match_load(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_match public.bf_complex_matches;
begin
  select * into v_match from public.bf_complex_matches m
  where m.id = p_match and (m.host_user_id = p_user or m.guest_user_id = p_user);
  if not found then raise exception 'Complex Mode match not found.'; end if;
  return to_jsonb(v_match);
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
    and guest_user_id is not null and guest_deck_id is not null;
  return found;
end;
$$;

create or replace function public.bf_complex_match_submit(p_user uuid, p_match uuid, p_version integer, p_plan jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.bf_complex_matches;
begin
  if jsonb_typeof(p_plan) <> 'array' or jsonb_array_length(p_plan) > 16 then
    raise exception 'Submit a valid turn plan.';
  end if;
  select * into v_match from public.bf_complex_matches m where m.id = p_match for update;
  if not found or (v_match.host_user_id <> p_user and v_match.guest_user_id <> p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.version <> p_version or v_match.status <> 'planning' then
    raise exception 'The match changed. Refresh before submitting.';
  end if;
  if v_match.host_user_id = p_user then
    if v_match.host_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches set host_plan = p_plan, updated_at = now() where id = p_match returning * into v_match;
  else
    if v_match.guest_plan is not null then raise exception 'Your plan is already locked.'; end if;
    update public.bf_complex_matches set guest_plan = p_plan, updated_at = now() where id = p_match returning * into v_match;
  end if;
  if v_match.host_plan is not null and v_match.guest_plan is not null then
    update public.bf_complex_matches set status = 'resolving', version = version + 1, updated_at = now()
    where id = p_match returning * into v_match;
  end if;
  return jsonb_build_object('status', v_match.status, 'version', v_match.version);
end;
$$;

create or replace function public.bf_complex_match_commit_resolution(
  p_user uuid, p_match uuid, p_version integer, p_state jsonb, p_events jsonb, p_status text, p_winner uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('planning', 'complete') or jsonb_typeof(p_events) <> 'array' then
    raise exception 'Invalid resolution result.';
  end if;
  update public.bf_complex_matches
  set state = p_state, last_events = p_events, status = p_status, winner_user_id = p_winner,
      host_plan = null, guest_plan = null, version = version + 1, updated_at = now()
  where id = p_match and version = p_version and status = 'resolving'
    and (host_user_id = p_user or guest_user_id = p_user);
  return found;
end;
$$;

create or replace function public.bf_complex_match_forfeit(p_user uuid, p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_match public.bf_complex_matches;
begin
  select * into v_match from public.bf_complex_matches m where m.id = p_match for update;
  if not found or (v_match.host_user_id <> p_user and v_match.guest_user_id <> p_user) then
    raise exception 'Complex Mode match not found.';
  end if;
  if v_match.status in ('complete', 'forfeited') then raise exception 'This match is already over.'; end if;
  update public.bf_complex_matches
  set status = 'forfeited',
      state = case when state is null then null else jsonb_set(
        jsonb_set(state, '{phase}', '"complete"'::jsonb, true),
        '{winnerUserId}', to_jsonb(case when host_user_id = p_user then guest_user_id else host_user_id end), true
      ) end,
      winner_user_id = case when host_user_id = p_user then guest_user_id else host_user_id end,
      host_plan = null, guest_plan = null, version = version + 1, updated_at = now()
  where id = p_match returning * into v_match;
  return jsonb_build_object(
    'status', v_match.status, 'winner_user_id', v_match.winner_user_id, 'version', v_match.version
  );
end;
$$;

revoke all on function public.bf_complex_match_create(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_deck_cards(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_join(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_current(uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_load(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_start(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.bf_complex_match_submit(uuid, uuid, integer, jsonb) from public, anon, authenticated;
revoke all on function public.bf_complex_match_commit_resolution(uuid, uuid, integer, jsonb, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function public.bf_complex_match_forfeit(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bf_complex_match_create(uuid, uuid) to service_role;
grant execute on function public.bf_complex_match_deck_cards(uuid, uuid) to service_role;
grant execute on function public.bf_complex_match_join(uuid, text, uuid) to service_role;
grant execute on function public.bf_complex_match_current(uuid) to service_role;
grant execute on function public.bf_complex_match_load(uuid, uuid) to service_role;
grant execute on function public.bf_complex_match_start(uuid, uuid, jsonb) to service_role;
grant execute on function public.bf_complex_match_submit(uuid, uuid, integer, jsonb) to service_role;
grant execute on function public.bf_complex_match_commit_resolution(uuid, uuid, integer, jsonb, jsonb, text, uuid) to service_role;
grant execute on function public.bf_complex_match_forfeit(uuid, uuid) to service_role;
