-- Beast Fusion initial schema.
-- Run this once in the Supabase SQL Editor for the project configured in Secrets.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  avatar_url text,
  total_xp integer not null default 0 check (total_xp >= 0),
  level integer not null default 1 check (level >= 1),
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  matches_played integer not null default 0 check (matches_played >= 0),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_ci_idx
  on public.profiles (lower(username));

create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  image_path text,
  element text not null check (element in ('Air', 'Water', 'Earth')),
  power integer not null check (power between 0 and 10),
  category text not null check (category in ('Animal', 'Fusion')),
  description text not null default '',
  recipe jsonb,
  copies integer not null default 1 check (copies between 1 and 99),
  crop_x integer not null default 50 check (crop_x between 0 and 100),
  crop_y integer not null default 50 check (crop_y between 0 and 100),
  created_at timestamptz not null default now()
);
create index if not exists cards_owner_created_idx on public.cards (owner_id, created_at desc);

create or replace function public.validate_fusion_recipe()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_parent_ids uuid[];
  v_parent_count integer;
  v_element_count integer;
begin
  if new.category <> 'Fusion' then return new; end if;
  if jsonb_typeof(new.recipe) <> 'object'
    or jsonb_typeof(new.recipe->'parents') <> 'array' then
    raise exception 'A fusion must include a recipe with two or three parent cards';
  end if;
  select array_agg((value #>> '{}')::uuid), count(*)
    into v_parent_ids, v_parent_count
    from jsonb_array_elements(new.recipe->'parents');
  if v_parent_count not in (2, 3)
    or cardinality(v_parent_ids) <> v_parent_count then
    raise exception 'A fusion recipe must use two or three different cards';
  end if;
  if (select count(*) from public.cards c
      where c.id = any(v_parent_ids) and c.owner_id = new.owner_id) <> v_parent_count then
    raise exception 'Fusion ingredients must be cards in your own collection';
  end if;
  if v_parent_count = 3 then
    select count(distinct c.element) into v_element_count
      from public.cards c where c.id = any(v_parent_ids) and c.owner_id = new.owner_id;
    if v_element_count <> 3 then
      raise exception 'A special three-card recipe needs one card from each element';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists validate_fusion_recipe_before_save on public.cards;
create trigger validate_fusion_recipe_before_save
before insert or update of category, recipe, owner_id on public.cards
for each row execute function public.validate_fusion_recipe();

create table if not exists public.decks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 40),
  card_ids uuid[] not null check (cardinality(card_ids) = 12),
  updated_at timestamptz not null default now()
);
create index if not exists decks_owner_updated_idx on public.decks (owner_id, updated_at desc);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('1v1', '2v2', 'battle-royale')),
  difficulty text not null check (difficulty in ('easy', 'normal', 'hard')),
  status text not null default 'active' check (status in ('active', 'completed', 'abandoned')),
  deck_snapshot jsonb not null,
  schedule jsonb not null default '[]'::jsonb,
  current_turn integer not null default 0 check (current_turn between 0 and 6),
  scores integer[] not null default array[0, 0]::integer[],
  turn_log jsonb not null default '[]'::jsonb,
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  outcome text check (outcome in ('win', 'loss', 'draw')),
  level_before integer,
  level_after integer,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists matches_owner_created_idx on public.matches (owner_id, created_at desc);
alter table public.matches add column if not exists schedule jsonb not null default '[]'::jsonb;
alter table public.matches add column if not exists level_before integer;
alter table public.matches add column if not exists level_after integer;
update public.matches set schedule =
  '[{"biome":"Air","rank":"Highest"},{"biome":"Water","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Air","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Water","rank":"Lowest"}]'::jsonb
  where schedule = '[]'::jsonb;

alter table public.profiles enable row level security;
alter table public.cards enable row level security;
alter table public.decks enable row level security;
alter table public.matches enable row level security;

drop policy if exists "Players read their own profile" on public.profiles;
create policy "Players read their own profile" on public.profiles
  for select to authenticated using (id = auth.uid());
drop policy if exists "Players update their public profile fields" on public.profiles;
create policy "Players update their public profile fields" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (username, avatar_url) on public.profiles to authenticated;
grant select on public.profiles to authenticated;

drop policy if exists "Players read their own cards" on public.cards;
create policy "Players read their own cards" on public.cards
  for select to authenticated using (owner_id = auth.uid());
drop policy if exists "Players create their own cards" on public.cards;
create policy "Players create their own cards" on public.cards
  for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "Players update their own cards" on public.cards;
create policy "Players update their own cards" on public.cards
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "Players delete their own cards" on public.cards;
create policy "Players delete their own cards" on public.cards
  for delete to authenticated using (owner_id = auth.uid());
revoke insert, update on public.cards from authenticated;
grant select, delete on public.cards to authenticated;
grant insert (owner_id, name, image_path, element, power, category, description, recipe, crop_x, crop_y)
  on public.cards to authenticated;
grant update (name, image_path, element, power, category, description, recipe, crop_x, crop_y)
  on public.cards to authenticated;

drop policy if exists "Players read their own decks" on public.decks;
create policy "Players read their own decks" on public.decks
  for select to authenticated using (owner_id = auth.uid());
drop policy if exists "Players manage their own decks" on public.decks;
create policy "Players manage their own decks" on public.decks
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.decks to authenticated;

drop policy if exists "Players read their own matches" on public.matches;
create policy "Players read their own matches" on public.matches
  for select to authenticated using (owner_id = auth.uid());
grant select on public.matches to authenticated;

create or replace function public.level_for_xp(p_total_xp integer)
returns integer
language plpgsql immutable strict
set search_path = pg_catalog
as $$
declare
  v_level integer := 1;
  v_remaining integer := greatest(p_total_xp, 0);
  v_cost integer;
begin
  loop
    v_cost := 100 + ((v_level - 1) * 50);
    exit when v_remaining < v_cost;
    v_remaining := v_remaining - v_cost;
    v_level := v_level + 1;
  end loop;
  return v_level;
end;
$$;

create or replace function public.seed_starter_cards(p_owner_id uuid)
returns void
language sql security definer
set search_path = public, pg_temp
as $$
  insert into public.cards (owner_id, name, element, power, category, description)
  select p_owner_id, s.name, s.element, s.power, 'Animal', s.description
  from (values
    ('Breeze Hare', 'Air', 4, 'A quick-footed hare that rides the high currents.'),
    ('Cloud Kestrel', 'Air', 7, 'A sharp-eyed hunter that circles above the canopy.'),
    ('Mistral Fox', 'Air', 6, 'A clever fox whose tail stirs a clean wind.'),
    ('Gale Owl', 'Air', 8, 'A night flyer that listens for distant storms.'),
    ('Tide Otter', 'Water', 5, 'A curious otter, at home in every river bend.'),
    ('Reef Turtle', 'Water', 3, 'An old traveler with a shell patterned by the sea.'),
    ('Moon Heron', 'Water', 7, 'A patient fisher that hunts beneath moonlit waves.'),
    ('Pearl Seal', 'Water', 4, 'A playful seal that dives through foaming surf.'),
    ('Moss Bear', 'Earth', 0, 'A gentle giant that guards the oldest groves.'),
    ('Cinder Lynx', 'Earth', 8, 'A quiet lynx with ember-bright eyes.'),
    ('Quartz Ram', 'Earth', 6, 'A sure-footed climber with crystal horns.'),
    ('Thorn Badger', 'Earth', 5, 'A stubborn burrower who stands its ground.')
  ) as s(name, element, power, description)
  where not exists (
    select 1 from public.cards c where c.owner_id = p_owner_id
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_username text;
begin
  v_username := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
  if v_username is null then
    v_username := 'Ranger-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  end if;
  insert into public.profiles (id, username)
  values (new.id, v_username)
  on conflict (id) do nothing;
  perform public.seed_starter_cards(new.id);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_beast_fusion on auth.users;
create trigger on_auth_user_created_beast_fusion
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.initialize_profile()
returns public.profiles
language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_profile public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  insert into public.profiles (id, username)
  values (auth.uid(), 'Ranger-' || upper(substr(replace(auth.uid()::text, '-', ''), 1, 6)))
  on conflict (id) do nothing;
  perform public.seed_starter_cards(auth.uid());
  select * into v_profile from public.profiles where id = auth.uid();
  return v_profile;
end;
$$;

-- Validate 12-card decks and make it impossible to include more copies than owned.
create or replace function public.validate_deck_cards()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_requested record;
  v_owned integer;
begin
  if new.owner_id <> auth.uid() then raise exception 'Deck owner must be the signed-in player'; end if;
  if cardinality(new.card_ids) <> 12 then raise exception 'A deck must contain exactly 12 cards'; end if;
  for v_requested in
    select card_id, count(*)::integer as wanted
    from unnest(new.card_ids) as card_id
    group by card_id
  loop
    select copies into v_owned from public.cards
      where id = v_requested.card_id and owner_id = new.owner_id;
    if v_owned is null or v_requested.wanted > v_owned then
      raise exception 'Deck contains an unowned card or exceeds the owned copy count';
    end if;
  end loop;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists decks_validate_cards on public.decks;
create trigger decks_validate_cards before insert or update on public.decks
  for each row execute procedure public.validate_deck_cards();

create or replace function public.save_deck(p_name text, p_card_ids uuid[], p_deck_id uuid default null)
returns public.decks
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_deck public.decks;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Enter a deck name'; end if;
  if cardinality(p_card_ids) <> 12 then raise exception 'A deck must contain exactly 12 cards'; end if;
  if p_deck_id is null then
    insert into public.decks(owner_id, name, card_ids) values (auth.uid(), trim(p_name), p_card_ids)
    returning * into v_deck;
  else
    update public.decks set name = trim(p_name), card_ids = p_card_ids
      where id = p_deck_id and owner_id = auth.uid()
      returning * into v_deck;
    if v_deck.id is null then raise exception 'Deck not found'; end if;
  end if;
  return v_deck;
end;
$$;

create or replace function public.delete_deck(p_deck_id uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.decks where id = p_deck_id and owner_id = auth.uid();
  return found;
end;
$$;

drop function if exists public.start_match(text, text, uuid);
create or replace function public.start_match(
  p_mode text, p_difficulty text, p_deck_id uuid, p_schedule jsonb default null
)
returns public.matches
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_deck public.decks;
  v_cards jsonb;
  v_seats integer;
  v_snapshot jsonb;
  v_schedule jsonb;
  v_challenge jsonb;
  v_match public.matches;
begin
  if auth.uid() is null then raise exception 'Sign in is required'; end if;
  if p_mode not in ('1v1', '2v2', 'battle-royale') then raise exception 'Invalid game mode'; end if;
  if p_difficulty not in ('easy', 'normal', 'hard') then raise exception 'Invalid bot difficulty'; end if;
  v_schedule := coalesce(p_schedule,
    '[{"biome":"Air","rank":"Highest"},{"biome":"Water","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Air","rank":"Lowest"},{"biome":"Earth","rank":"Highest"},{"biome":"Water","rank":"Lowest"}]'::jsonb);
  if jsonb_typeof(v_schedule) <> 'array' or jsonb_array_length(v_schedule) <> 6 then
    raise exception 'A match schedule must contain exactly six turns';
  end if;
  for v_challenge in select value from jsonb_array_elements(v_schedule)
  loop
    if coalesce(v_challenge->>'biome', '') not in ('Air', 'Water', 'Earth')
      or coalesce(v_challenge->>'rank', '') not in ('Highest', 'Lowest') then
      raise exception 'Schedule turns must use a valid biome and power objective';
    end if;
  end loop;
  select * into v_deck from public.decks where id = p_deck_id and owner_id = auth.uid();
  if v_deck.id is null then raise exception 'Choose one of your saved decks'; end if;
  select jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'image_path', c.image_path, 'element', c.element,
    'power', c.power, 'category', c.category, 'description', c.description,
    'recipe', c.recipe, 'copies', c.copies, 'crop_x', c.crop_x, 'crop_y', c.crop_y
  ) order by d.ordinality)
  into v_cards
  from unnest(v_deck.card_ids) with ordinality as d(card_id, ordinality)
  join public.cards c on c.id = d.card_id and c.owner_id = auth.uid();
  if jsonb_array_length(coalesce(v_cards, '[]'::jsonb)) <> 12 then
    raise exception 'The chosen deck no longer contains 12 available cards';
  end if;
  v_seats := case p_mode when '1v1' then 2 when '2v2' then 4 else 4 end;
  select jsonb_build_object('participants', jsonb_agg(
    jsonb_build_object(
      'seat', i,
      'team', case when p_mode = '2v2' then mod(i, 2) else i end,
      'is_human', i = 0,
      'name', case when i = 0 then 'You' else case i when 1 then 'Mica' when 2 then 'Bramble' else 'Skye' end end,
      'deck', v_cards
    ) order by i
  )) into v_snapshot
  from generate_series(0, v_seats - 1) i;

  insert into public.matches(owner_id, mode, difficulty, deck_snapshot, schedule, scores)
  values (auth.uid(), p_mode, p_difficulty, v_snapshot, v_schedule, array_fill(0, array[v_seats]))
  returning * into v_match;
  return v_match;
end;
$$;

create or replace function public.play_match_turn(
  p_match_id uuid,
  p_human_card_id uuid,
  p_bot_choices jsonb
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
  v_turn integer;
  v_element text;
  v_objective text;
  v_challenge jsonb;
  v_choices jsonb := '[]'::jsonb;
  v_card jsonb;
  v_seat integer;
  v_seats integer;
  v_power integer;
  v_points integer[];
  v_scores integer[];
  v_best integer;
  v_turn_result jsonb;
  v_participant jsonb;
  v_choice jsonb;
  v_card_id uuid;
  v_deck_copies integer;
  v_played_copies integer;
  v_player record;
begin
  select * into v_match from public.matches
    where id = p_match_id and owner_id = auth.uid() for update;
  if v_match.id is null then raise exception 'Match not found'; end if;
  if v_match.status <> 'active' then raise exception 'This match is already complete'; end if;
  if v_match.current_turn >= 6 then raise exception 'All six turns have been played'; end if;
  v_turn := v_match.current_turn + 1;
  v_challenge := v_match.schedule -> (v_turn - 1);
  v_element := v_challenge->>'biome';
  v_objective := v_challenge->>'rank';
  v_seats := array_length(v_match.scores, 1);
  v_choices := jsonb_build_array(jsonb_build_object('seat', 0, 'card_id', p_human_card_id));
  if jsonb_typeof(coalesce(p_bot_choices, 'null'::jsonb)) <> 'array'
     or jsonb_array_length(p_bot_choices) <> v_seats - 1 then
    raise exception 'Submit one legal bot choice for every other seat';
  end if;
  for v_choice in select value from jsonb_array_elements(p_bot_choices)
  loop
    v_seat := (v_choice ->> 'seat')::integer;
    if v_seat < 1 or v_seat >= v_seats
       or exists (select 1 from jsonb_array_elements(v_choices) x where (x->>'seat')::integer = v_seat) then
      raise exception 'Invalid participant seat';
    end if;
    v_choices := v_choices || jsonb_build_array(v_choice);
  end loop;
  if jsonb_array_length(v_choices) <> v_seats then raise exception 'Every seat must play one card'; end if;

  for v_choice in select value from jsonb_array_elements(v_choices)
  loop
    v_seat := (v_choice ->> 'seat')::integer;
    v_card_id := (v_choice ->> 'card_id')::uuid;
    select p into v_participant
      from jsonb_array_elements(v_match.deck_snapshot -> 'participants') p
      where (p->>'seat')::integer = v_seat;
    select c into v_card
      from jsonb_array_elements(v_participant -> 'deck') c
      where (c->>'id')::uuid = v_card_id;
    if v_card is null then raise exception 'A participant played a card outside the match deck'; end if;
    select count(*) into v_deck_copies
      from jsonb_array_elements(v_participant -> 'deck') deck_card
      where (deck_card->>'id')::uuid = v_card_id;
    select count(*) into v_played_copies
      from jsonb_array_elements(v_match.turn_log) old_turn,
        jsonb_array_elements(old_turn -> 'choices') old_choice
      where (old_choice->>'seat')::integer = v_seat
        and (old_choice->>'card_id')::uuid = v_card_id;
    if v_played_copies >= v_deck_copies then
      raise exception 'A played card copy cannot be reused';
    end if;
  end loop;

  v_points := array_fill(0, array[v_seats]);
  for v_choice in select value from jsonb_array_elements(v_choices)
  loop
    v_seat := (v_choice ->> 'seat')::integer;
    select c into v_card
      from jsonb_array_elements(
        (select p->'deck' from jsonb_array_elements(v_match.deck_snapshot->'participants') p
         where (p->>'seat')::integer = v_seat)
      ) c where (c->>'id')::uuid = (v_choice->>'card_id')::uuid;
    if v_card->>'element' = v_element then v_points[v_seat + 1] := v_points[v_seat + 1] + 1; end if;
  end loop;
  select case when v_objective = 'Highest' then max((c->>'power')::integer)
              else min((c->>'power')::integer) end
    into v_best
    from jsonb_array_elements(v_choices) choice
    join lateral (
      select card_value as c
      from jsonb_array_elements(
        (select p->'deck' from jsonb_array_elements(v_match.deck_snapshot->'participants') p
         where (p->>'seat')::integer = (choice->>'seat')::integer)
      ) card_value
      where (card_value->>'id')::uuid = (choice->>'card_id')::uuid
    ) c on true;
  for v_choice in select value from jsonb_array_elements(v_choices)
  loop
    v_seat := (v_choice ->> 'seat')::integer;
    select c into v_card
      from jsonb_array_elements(
        (select p->'deck' from jsonb_array_elements(v_match.deck_snapshot->'participants') p
         where (p->>'seat')::integer = v_seat)
      ) c where (c->>'id')::uuid = (v_choice->>'card_id')::uuid;
    if (v_card->>'power')::integer = v_best then v_points[v_seat + 1] := v_points[v_seat + 1] + 1; end if;
  end loop;
  v_scores := v_match.scores;
  for v_seat in 1..v_seats loop
    v_scores[v_seat] := v_scores[v_seat] + v_points[v_seat];
  end loop;

  v_turn_result := jsonb_build_object(
    'turn', v_turn, 'element', v_element, 'objective', v_objective,
    'choices', v_choices, 'points', to_jsonb(v_points), 'scores', to_jsonb(v_scores)
  );
  update public.matches set current_turn = v_turn, scores = v_scores,
    turn_log = turn_log || jsonb_build_array(v_turn_result),
    status = case when v_turn = 6 then 'completed' else status end,
    completed_at = case when v_turn = 6 then now() else completed_at end
  where id = p_match_id returning * into v_match;
  return jsonb_build_object(
    'turn', v_turn, 'element', v_element, 'objective', v_objective,
    'choices', v_choices, 'points', to_jsonb(v_points), 'scores', to_jsonb(v_scores),
    'complete', v_turn = 6
  );
end;
$$;

create or replace function public.finish_match(p_match_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.matches;
  v_profile public.profiles;
  v_level_before integer;
  v_human integer;
  v_opponent integer;
  v_xp integer;
  v_outcome text;
  v_won boolean := false;
  v_draw boolean := false;
  v_scores integer[];
  v_top integer;
begin
  select * into v_match from public.matches
    where id = p_match_id and owner_id = auth.uid() for update;
  if v_match.id is null then raise exception 'Match not found'; end if;
  if v_match.current_turn <> 6 or v_match.status <> 'completed' then
    raise exception 'Complete all six turns before claiming a result';
  end if;
  if v_match.xp_awarded > 0 or v_match.outcome is not null then
    select * into v_profile from public.profiles where id = auth.uid();
    return jsonb_build_object('xp', v_match.xp_awarded, 'outcome', v_match.outcome,
      'scores', to_jsonb(v_match.scores), 'total_xp', v_profile.total_xp, 'level', v_profile.level,
      'already_awarded', true);
  end if;
  v_scores := v_match.scores;
  v_human := v_scores[1];
  if v_match.mode = '2v2' then
    -- Seat 0 (human) and seat 2 share Team A; seats 1 and 3 are Team B.
    v_human := v_scores[1] + v_scores[3];
    v_opponent := v_scores[2] + v_scores[4];
    v_draw := v_human = v_opponent;
    v_won := v_human > v_opponent;
  elsif v_match.mode = 'battle-royale' then
    select max(s) into v_top from unnest(v_scores) s;
    v_draw := v_scores[1] = v_top and (select count(*) from unnest(v_scores) s where s = v_top) > 1;
    v_won := v_scores[1] = v_top and not v_draw;
  else
    v_opponent := v_scores[2];
    v_draw := v_human = v_opponent;
    v_won := v_human > v_opponent;
  end if;
  v_outcome := case when v_draw then 'draw' when v_won then 'win' else 'loss' end;
  v_xp := case
    when v_draw then 70
    when v_match.mode = 'battle-royale' and v_won then 120
    when v_match.mode = 'battle-royale' then 40
    when v_won then 100
    else 40
  end;
  select level into v_level_before from public.profiles where id = auth.uid();
  update public.profiles set total_xp = total_xp + v_xp,
    level = public.level_for_xp(total_xp + v_xp),
    wins = wins + case when v_won then 1 else 0 end,
    losses = losses + case when not v_won and not v_draw then 1 else 0 end,
    matches_played = matches_played + 1
    where id = auth.uid() returning * into v_profile;
  update public.matches set xp_awarded = v_xp, outcome = v_outcome,
    level_before = v_level_before, level_after = v_profile.level
    where id = p_match_id;
  return jsonb_build_object('xp', v_xp, 'outcome', v_outcome, 'scores', to_jsonb(v_scores),
    'total_xp', v_profile.total_xp, 'level', v_profile.level, 'already_awarded', false);
end;
$$;

revoke all on function public.seed_starter_cards(uuid) from public;
revoke all on function public.handle_new_user() from public;
revoke all on function public.validate_deck_cards() from public;
revoke all on function public.level_for_xp(integer) from public;
revoke all on function public.initialize_profile() from public;
revoke all on function public.save_deck(text, uuid[], uuid) from public;
revoke all on function public.delete_deck(uuid) from public;
revoke all on function public.start_match(text, text, uuid, jsonb) from public;
revoke all on function public.play_match_turn(uuid, uuid, jsonb) from public;
revoke all on function public.finish_match(uuid) from public;
grant execute on function public.initialize_profile() to authenticated;
grant execute on function public.save_deck(text, uuid[], uuid) to authenticated;
grant execute on function public.delete_deck(uuid) to authenticated;
grant execute on function public.start_match(text, text, uuid, jsonb) to authenticated;
grant execute on function public.play_match_turn(uuid, uuid, jsonb) to authenticated;
grant execute on function public.finish_match(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-art', 'card-art', false, 8388608, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = 8388608,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

drop policy if exists "Players read their own card art" on storage.objects;
create policy "Players read their own card art" on storage.objects
  for select to authenticated using (
    bucket_id = 'card-art' and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "Players upload their own card art" on storage.objects;
create policy "Players upload their own card art" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'card-art' and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "Players update their own card art" on storage.objects;
create policy "Players update their own card art" on storage.objects
  for update to authenticated using (
    bucket_id = 'card-art' and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'card-art' and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists "Players remove their own card art" on storage.objects;
create policy "Players remove their own card art" on storage.objects
  for delete to authenticated using (
    bucket_id = 'card-art' and (storage.foldername(name))[1] = auth.uid()::text
  );
