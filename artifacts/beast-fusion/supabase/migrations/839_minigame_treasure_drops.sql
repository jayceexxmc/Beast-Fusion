begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table public.bf_minigame_treasure_drops (
  user_id uuid not null references public.profiles(id) on delete cascade,
  game text not null check (game in (
    'mini_room','chess','checkers','beastdoku','beast_peggle',
    'trophy_wars','word_rush','animal_quiz','bible_trivia','gladiator_pit'
  )),
  source_id uuid not null,
  treasure_roll integer not null check (treasure_roll between 0 and 99),
  treasure_status text not null check (treasure_status in ('miss','pending','awarded')),
  one_of_one_roll integer not null check (one_of_one_roll between 0 and 999),
  one_of_one_status text not null check (one_of_one_status in ('miss','pending','awarded')),
  treasure jsonb,
  one_of_one_treasure jsonb,
  created_at timestamptz not null default clock_timestamp(),
  treasure_awarded_at timestamptz,
  one_of_one_awarded_at timestamptz,
  primary key (user_id, game, source_id),
  check (
    (treasure_roll >= 5 and treasure_status = 'miss')
    or (treasure_roll < 5 and treasure_status in ('pending','awarded'))
  ),
  check (
    (one_of_one_roll >= 1 and one_of_one_status = 'miss')
    or (one_of_one_roll = 0 and one_of_one_status in ('pending','awarded'))
  ),
  check (
    (treasure_status = 'awarded' and treasure is not null and treasure_awarded_at is not null)
    or (treasure_status <> 'awarded' and treasure is null and treasure_awarded_at is null)
  ),
  check (
    (one_of_one_status = 'awarded' and one_of_one_treasure is not null and one_of_one_awarded_at is not null)
    or (one_of_one_status <> 'awarded' and one_of_one_treasure is null and one_of_one_awarded_at is null)
  )
);
create index bf_minigame_treasure_pending
  on public.bf_minigame_treasure_drops(user_id, created_at)
  where treasure_status = 'pending' or one_of_one_status = 'pending';
alter table public.bf_minigame_treasure_drops enable row level security;
revoke all on public.bf_minigame_treasure_drops from public, anon, authenticated;

create function public.bf_record_minigame_treasure_drop(
  p_user uuid,
  p_game text,
  p_id uuid
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  treasure_value integer;
  one_of_one_value integer;
begin
  if p_user is null or p_id is null then return; end if;
  if p_game not in (
    'mini_room','chess','checkers','beastdoku','beast_peggle',
    'trophy_wars','word_rush','animal_quiz','bible_trivia','gladiator_pit'
  ) then
    raise exception 'Unsupported minigame treasure source';
  end if;

  treasure_value := floor(random() * 100)::integer;
  one_of_one_value := floor(random() * 1000)::integer;
  insert into public.bf_minigame_treasure_drops(
    user_id, game, source_id, treasure_roll, treasure_status,
    one_of_one_roll, one_of_one_status
  )
  values (
    p_user, p_game, p_id, treasure_value,
    case when treasure_value < 5 then 'pending' else 'miss' end,
    one_of_one_value,
    case when one_of_one_value = 0 then 'pending' else 'miss' end
  )
  on conflict (user_id, game, source_id) do nothing;
end
$function$;

create function public.bf_minigame_treasure_completion_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  participant record;
begin
  if tg_table_name = 'bf_mini_rooms' then
    if new.status = 'completed' and old.status <> 'completed'
      and new.game in ('youknow','blackjack','connect_four','chess','checkers')
      and jsonb_typeof(new.state->'results') = 'array' then
      for participant in
        select distinct seats.user_id
        from public.bf_mini_seats seats
        cross join lateral jsonb_array_elements(new.state->'results') result
        where seats.room_id = new.id
          and seats.user_id is not null
          and not seats.is_bot
          and not seats.forfeited
          and seats.seat = (result->>'seat')::integer
          and result->>'outcome' in ('win','loss','draw')
      loop
        perform public.bf_record_minigame_treasure_drop(participant.user_id, 'mini_room', new.id);
      end loop;
    end if;
  elsif tg_table_name = 'bf_chess_games' then
    if old.finished_at is null and new.finished_at is not null
      and new.position->>'outcome' in ('win','loss','draw') then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'chess', new.id);
    end if;
  elsif tg_table_name = 'bf_checkers_games' then
    if old.finished_at is null and new.finished_at is not null
      and new.position->>'outcome' in ('win','loss','draw') then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'checkers', new.id);
    end if;
  elsif tg_table_name = 'bf_beastdoku_puzzles' then
    if old.completed_at is null and new.completed_at is not null and new.abandoned_at is null then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'beastdoku', new.id);
    end if;
  elsif tg_table_name = 'bf_peggle_levels' then
    if old.status = 'active' and new.status in ('won','lost') then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'beast_peggle', new.id);
    end if;
  elsif tg_table_name = 'bf_trophy_wars_matches' then
    if old.completed_at is null and new.completed_at is not null and new.payout is not null then
      for participant in
        select distinct user_id
        from unnest(array[new.user_id, new.co_op_user_id]) as users(user_id)
        where user_id is not null
      loop
        perform public.bf_record_minigame_treasure_drop(participant.user_id, 'trophy_wars', new.id);
      end loop;
    end if;
  elsif tg_table_name = 'bf_word_rush_rounds' then
    if old.settled_at is null and new.settled_at is not null then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'word_rush', new.id);
    end if;
  elsif tg_table_name = 'bf_animal_quiz_runs' then
    if old.status <> 'ended' and new.status = 'ended'
      and new.end_reason in ('three_strikes','offline_complete') then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'animal_quiz', new.id);
    end if;
  elsif tg_table_name = 'bf_bible_trivia_runs' then
    if old.status <> 'ended' and new.status = 'ended'
      and new.end_reason in ('three_strikes','set_complete','offline_complete') then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'bible_trivia', new.id);
    end if;
  elsif tg_table_name = 'bf_gladiator_bets' then
    if old.status = 'open' and new.status in ('won','lost') then
      perform public.bf_record_minigame_treasure_drop(new.user_id, 'gladiator_pit', new.id);
    end if;
  end if;
  return new;
end
$function$;

create trigger bf_mini_room_treasure_completion
  after update of status on public.bf_mini_rooms
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_chess_treasure_completion
  after update of finished_at on public.bf_chess_games
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_checkers_treasure_completion
  after update of finished_at on public.bf_checkers_games
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_beastdoku_treasure_completion
  after update of completed_at on public.bf_beastdoku_puzzles
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_peggle_treasure_completion
  after update of status on public.bf_peggle_levels
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_trophy_wars_treasure_completion
  after update of completed_at on public.bf_trophy_wars_matches
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_word_rush_treasure_completion
  after update of settled_at on public.bf_word_rush_rounds
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_animal_quiz_treasure_completion
  after update of status on public.bf_animal_quiz_runs
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_bible_trivia_treasure_completion
  after update of status on public.bf_bible_trivia_runs
  for each row execute function public.bf_minigame_treasure_completion_trigger();
create trigger bf_gladiator_treasure_completion
  after update of status on public.bf_gladiator_bets
  for each row execute function public.bf_minigame_treasure_completion_trigger();

create function public.bf_minigame_random_treasure_reward()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $function$
declare
  weights integer[];
  rarities text[] := array['common','uncommon','rare','epic','mythical','legendary'];
  total_weight integer := 0;
  roll_weight integer;
  cumulative_weight integer := 0;
  selected_rarity text;
  selected public.bf_treasure_catalog;
  rarity_index integer;
begin
  select crate.rarity_weights into weights
  from public.bf_crate_types crate
  where crate.key = 'wild';
  if weights is null or cardinality(weights) <> 6 then
    raise exception 'Wild Pack rarity odds are unavailable';
  end if;

  for rarity_index in 1..6 loop
    if coalesce(weights[rarity_index],0) > 0 and exists (
      select 1 from public.bf_treasure_catalog catalog
      where catalog.active and catalog.rarity = rarities[rarity_index]
    ) then
      total_weight := total_weight + weights[rarity_index];
    end if;
  end loop;
  if total_weight <= 0 then return null; end if;

  roll_weight := floor(random() * total_weight)::integer + 1;
  for rarity_index in 1..6 loop
    if coalesce(weights[rarity_index],0) > 0 and exists (
      select 1 from public.bf_treasure_catalog catalog
      where catalog.active and catalog.rarity = rarities[rarity_index]
    ) then
      cumulative_weight := cumulative_weight + weights[rarity_index];
      if roll_weight <= cumulative_weight then
        selected_rarity := rarities[rarity_index];
        exit;
      end if;
    end if;
  end loop;

  select * into selected
  from public.bf_treasure_catalog catalog
  where catalog.active and catalog.rarity = selected_rarity
  order by random()
  limit 1;
  if selected.id is null then return null; end if;
  return jsonb_build_object(
    'id', selected.id, 'name', selected.name, 'rarity', selected.rarity,
    'image_path', selected.image_path, 'quantity', 1, 'is_one_of_one', false
  );
end
$function$;

create function public.bf_minigame_treasure_bonus(
  p_game text default null,
  p_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  drop_row public.bf_minigame_treasure_drops;
  reward jsonb;
  selected public.bf_treasure_catalog;
  items jsonb := '[]'::jsonb;
  newly_awarded boolean;
  newly_awarded_one_of_one boolean;
begin
  if uid is null then raise exception 'Sign in to collect minigame rewards'; end if;
  if (p_game is null) <> (p_id is null) then raise exception 'Specify both the minigame and its ID'; end if;
  if p_game is not null and p_game not in (
    'mini_room','chess','checkers','beastdoku','beast_peggle',
    'trophy_wars','word_rush','animal_quiz','bible_trivia','gladiator_pit'
  ) then
    raise exception 'Unsupported minigame treasure source';
  end if;

  for drop_row in
    select * from public.bf_minigame_treasure_drops
    where user_id = uid
      and (
        (p_game is null and (treasure_status = 'pending' or one_of_one_status = 'pending'))
        or (game = p_game and source_id = p_id)
      )
    order by created_at
    limit 50
    for update
  loop
    newly_awarded := false;
    newly_awarded_one_of_one := false;
    if drop_row.treasure_status = 'pending' then
      reward := public.bf_minigame_random_treasure_reward();
      if reward is not null then
        insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
        values (uid, (reward->>'id')::uuid, 1)
        on conflict (user_id, treasure_id) do update
          set quantity = public.bf_treasure_inventory.quantity + 1,
              acquired_at = clock_timestamp();
        update public.bf_minigame_treasure_drops
        set treasure_status = 'awarded', treasure = reward,
            treasure_awarded_at = clock_timestamp()
        where user_id = uid and game = drop_row.game and source_id = drop_row.source_id
        returning * into drop_row;
        newly_awarded := true;
      end if;
    end if;

    if drop_row.one_of_one_status = 'pending' then
      perform pg_advisory_xact_lock(hashtextextended('bf-care-treasure-one-of-one', 0));
      select * into selected
      from public.bf_treasure_catalog catalog
      where catalog.active
        and catalog.rarity = 'one_of_one'
        and not exists (
          select 1 from public.bf_treasure_one_of_one_claims claim
          where claim.treasure_id = catalog.id
        )
      order by random()
      limit 1
      for update;
      if selected.id is not null then
        insert into public.bf_treasure_one_of_one_claims(treasure_id, user_id, request_id)
        values (selected.id, uid, drop_row.source_id);
        insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
        values (uid, selected.id, 1)
        on conflict (user_id, treasure_id) do update
          set quantity = public.bf_treasure_inventory.quantity + 1,
              acquired_at = clock_timestamp();
        reward := jsonb_build_object(
          'id', selected.id, 'name', selected.name, 'rarity', selected.rarity,
          'image_path', selected.image_path, 'quantity', 1, 'is_one_of_one', true
        );
        update public.bf_minigame_treasure_drops
        set one_of_one_status = 'awarded', one_of_one_treasure = reward,
            one_of_one_awarded_at = clock_timestamp()
        where user_id = uid and game = drop_row.game and source_id = drop_row.source_id
        returning * into drop_row;
        newly_awarded_one_of_one := true;
      end if;
    end if;

    items := items || jsonb_build_array(jsonb_build_object(
      'game', drop_row.game, 'source_id', drop_row.source_id,
      'treasure_status', drop_row.treasure_status,
      'treasure', drop_row.treasure,
      'newly_awarded', newly_awarded,
      'one_of_one_status', drop_row.one_of_one_status,
      'one_of_one_treasure', drop_row.one_of_one_treasure,
      'newly_awarded_one_of_one', newly_awarded_one_of_one,
      'created_at', drop_row.created_at
    ));
  end loop;
  return jsonb_build_object('chance', 5, 'one_of_one_chance', 0.1, 'drops', items);
end
$function$;

create function public.bf_roguelite_random_one_of_one_treasure_reward()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $function$
declare
  selected public.bf_treasure_catalog;
begin
  select * into selected
  from public.bf_treasure_catalog catalog
  where catalog.active
    and catalog.rarity = 'one_of_one'
    and not exists (
      select 1 from public.bf_treasure_one_of_one_claims claim
      where claim.treasure_id = catalog.id
    )
  order by random()
  limit 1;
  if selected.id is null then return null; end if;
  return jsonb_build_object(
    'id', selected.id, 'name', selected.name, 'rarity', selected.rarity,
    'image_path', selected.image_path, 'quantity', 1, 'is_one_of_one', true
  );
end
$function$;

create or replace function public.bf_roguelite_grant_treasure(
  p_user_id uuid,
  p_reward jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  selected public.bf_treasure_catalog;
begin
  if p_user_id is null or jsonb_typeof(p_reward) is distinct from 'object'
    or length(coalesce(p_reward->>'id', '')) <> 36
    or coalesce(p_reward->>'id', '') !~ '^[0-9a-f-]+$' then
    raise exception 'The Rogue Run treasure reward is invalid';
  end if;

  if p_reward->>'rarity' = 'one_of_one' then
    perform pg_advisory_xact_lock(hashtextextended('bf-care-treasure-one-of-one', 0));
    select * into selected
    from public.bf_treasure_catalog catalog
    where catalog.active
      and catalog.rarity = 'one_of_one'
      and not exists (
        select 1 from public.bf_treasure_one_of_one_claims claim
        where claim.treasure_id = catalog.id
      )
    order by (catalog.id = (p_reward->>'id')::uuid) desc, random()
    limit 1
    for update;
    if selected.id is null then return null; end if;
    insert into public.bf_treasure_one_of_one_claims(treasure_id, user_id, request_id)
    values (selected.id, p_user_id, gen_random_uuid());
  else
    select * into selected
    from public.bf_treasure_catalog catalog
    where catalog.id = (p_reward->>'id')::uuid
      and catalog.active
      and catalog.rarity <> 'one_of_one'
    for share;
    if not found then raise exception 'The selected treasure is unavailable'; end if;
  end if;

  insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
  values (p_user_id, selected.id, 1)
  on conflict (user_id, treasure_id) do update
    set quantity = public.bf_treasure_inventory.quantity + 1,
        acquired_at = clock_timestamp();

  return jsonb_build_object(
    'id', selected.id, 'name', selected.name, 'rarity', selected.rarity,
    'image_path', selected.image_path, 'quantity', 1,
    'is_one_of_one', selected.rarity = 'one_of_one'
  );
end
$function$;

do $patch_roguelite_one_of_one$
declare
  definition text;
  old_block text;
  new_block text;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
  into definition;
  old_block := $old$      v_treasure:=null;
      if random()<public.bf_roguelite_bot_treasure_chance() then
        v_treasure:=public.bf_roguelite_random_treasure_reward();
      end if;$old$;
  new_block := $new$      v_treasure:=null;
      if random()<0.001 then
        v_treasure:=public.bf_roguelite_random_one_of_one_treasure_reward();
      end if;
      if v_treasure is null and random()<public.bf_roguelite_bot_treasure_chance() then
        v_treasure:=public.bf_roguelite_random_treasure_reward();
      end if;$new$;
  if definition is null or strpos(definition, old_block) = 0 then
    raise exception 'Could not update Rogue Run one-of-one treasure odds';
  end if;
  execute replace(definition, old_block, new_block);
end
$patch_roguelite_one_of_one$;

revoke all on function public.bf_record_minigame_treasure_drop(uuid,text,uuid),
  public.bf_minigame_treasure_completion_trigger(),
  public.bf_minigame_random_treasure_reward(),
  public.bf_roguelite_random_one_of_one_treasure_reward(),
  public.bf_roguelite_grant_treasure(uuid,jsonb),
  public.bf_minigame_treasure_bonus(text,uuid)
  from public, anon, authenticated;
grant execute on function public.bf_minigame_treasure_bonus(text,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
