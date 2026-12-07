begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.bf_care_level_preload_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_active_at timestamptz not null default clock_timestamp(),
  last_preload_attempt_at timestamptz
);
create index if not exists bf_care_level_preload_worker_idx
  on public.bf_care_level_preload_activity(last_preload_attempt_at asc nulls first, last_active_at desc, user_id);
alter table public.bf_care_level_preload_activity enable row level security;
revoke all on public.bf_care_level_preload_activity from public, anon, authenticated;

create table if not exists public.bf_care_level_reward_preloads (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  reward_level bigint not null check (reward_level > 1),
  reward jsonb not null check (jsonb_typeof(reward) = 'object'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id, card_id, reward_level)
);
alter table public.bf_care_level_reward_preloads enable row level security;
revoke all on public.bf_care_level_reward_preloads from public, anon, authenticated;

create or replace function public.bf_record_care_level_preload_activity()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  recorded_at timestamptz := clock_timestamp();
begin
  if uid is null then
    raise exception 'Sign in to record Care Den activity';
  end if;

  insert into public.bf_care_level_preload_activity as activity(user_id, last_active_at)
  values(uid, recorded_at)
  on conflict(user_id) do update
    set last_preload_attempt_at = case
          when activity.last_active_at < excluded.last_active_at - interval '24 hours' then null
          else activity.last_preload_attempt_at
        end,
        last_active_at = excluded.last_active_at;

  return jsonb_build_object('recorded', true, 'active_at', recorded_at);
end
$$;
revoke all on function public.bf_record_care_level_preload_activity() from public, anon;
grant execute on function public.bf_record_care_level_preload_activity() to authenticated, service_role;

-- Generate a reward description only. Inventory, currency, XP, and cards are
-- still granted atomically by the existing level-claim transaction.
create or replace function public.bf_care_level_reward_roll(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  roll integer := public.bf_random_int(400);
  crate_key text;
  animal_id uuid;
begin
  if p_user is null then
    return null;
  end if;

  if roll < 40 then
    return jsonb_build_object('kind', 'fusion_cell', 'roll', roll);
  elsif roll < 130 then
    select crate.key into crate_key
    from public.bf_crate_types crate
    where coalesce((public.bf_crate_config(crate.key)->>'available')::boolean, false)
    order by gen_random_uuid()
    limit 1;
    if crate_key is null then
      return null;
    end if;
    return jsonb_build_object('kind', 'crate', 'crate_key', crate_key, 'roll', roll);
  elsif roll < 220 then
    return jsonb_build_object('kind', 'account_xp', 'amount', 250, 'roll', roll);
  elsif roll < 310 then
    return jsonb_build_object('kind', 'coins', 'amount', 250, 'roll', roll);
  end if;

  select animal.id into animal_id
  from public.bf_illustrated_reward_pool(p_user) animal
  order by gen_random_uuid()
  limit 1;
  if animal_id is null then
    return jsonb_build_object('kind', 'coins', 'amount', 250, 'fallback', 'no_illustrated_card_available', 'roll', roll);
  end if;
  return jsonb_build_object('kind', 'card', 'catalog_id', animal_id, 'roll', roll);
end
$$;
revoke all on function public.bf_care_level_reward_roll(uuid) from public, anon, authenticated;

create or replace function public.bf_care_level_preload_progress_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_user uuid;
begin
  if tg_op = 'DELETE' then
    target_user := old.user_id;
  else
    target_user := new.user_id;
  end if;
  update public.bf_care_level_preload_activity
  set last_preload_attempt_at = null
  where user_id = target_user;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
revoke all on function public.bf_care_level_preload_progress_changed() from public, anon, authenticated;

drop trigger if exists bf_care_level_preload_companion_changed on public.bf_companions;
create trigger bf_care_level_preload_companion_changed
after insert or update of level, xp on public.bf_companions
for each row execute function public.bf_care_level_preload_progress_changed();

drop trigger if exists bf_care_level_preload_slot_changed on public.bf_care_pet_slots;
create trigger bf_care_level_preload_slot_changed
after insert or update of slot_number, card_id or delete on public.bf_care_pet_slots
for each row execute function public.bf_care_level_preload_progress_changed();

drop trigger if exists bf_care_level_preload_active_pet_changed on public.bf_care_active;
create trigger bf_care_level_preload_active_pet_changed
after insert or update of card_id on public.bf_care_active
for each row execute function public.bf_care_level_preload_progress_changed();

create or replace function public.bf_preload_recent_care_level_rewards(p_max_users integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  max_users integer := greatest(1, least(coalesce(p_max_users, 5), 20));
  target_user uuid;
  original_subject text := current_setting('request.jwt.claim.sub', true);
  pet record;
  current_level bigint;
  remaining_xp bigint;
  needed_xp bigint;
  v_claim_level bigint;
  reward_value jsonb;
  attempted integer := 0;
  preloaded integer := 0;
  has_more boolean := false;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('bf:care-level-reward-preload-worker', 0)) then
    return jsonb_build_object('attempted', 0, 'preloaded', 0, 'has_more', true, 'skipped', 'worker_busy');
  end if;

  while attempted < max_users loop
    target_user := null;
    select activity.user_id into target_user
    from public.bf_care_level_preload_activity activity
    join auth.users player on player.id = activity.user_id
    where activity.last_active_at >= clock_timestamp() - interval '24 hours'
      and (
        activity.last_preload_attempt_at is null
        or activity.last_preload_attempt_at < clock_timestamp() - interval '1 hour'
      )
      and (
        exists(select 1 from public.bf_care_active active where active.user_id = activity.user_id and active.card_id is not null)
        or exists(select 1 from public.bf_care_pet_slots slot where slot.user_id = activity.user_id)
      )
    order by activity.last_preload_attempt_at asc nulls first, activity.last_active_at desc, activity.user_id
    limit 1;

    if target_user is null then
      exit;
    end if;

    perform set_config('request.jwt.claim.sub', target_user::text, true);
    perform 1 from public.profiles where id = target_user for update;
    if found then
      -- Tick passive XP first so newly ready levels are included.
      perform public.bf_care_tick();

      for pet in
        select companion.card_id, companion.level, companion.xp
        from public.bf_companions companion
        where companion.user_id = target_user
          and (
            exists(select 1 from public.bf_care_active active where active.user_id = target_user and active.card_id = companion.card_id)
            or exists(select 1 from public.bf_care_pet_slots slot where slot.user_id = target_user and slot.card_id = companion.card_id)
          )
        order by companion.card_id
        for update
      loop
        current_level := pet.level;
        remaining_xp := pet.xp;
        while current_level < 9223372036854775806 loop
          needed_xp := public.bf_care_xp_needed(current_level);
          exit when needed_xp <= 0 or remaining_xp < needed_xp;

          v_claim_level := current_level + 1;
          if not exists (
            select 1 from public.bf_care_level_reward_preloads preload
            where preload.user_id = target_user
              and preload.card_id = pet.card_id
              and preload.reward_level = v_claim_level
          ) then
            reward_value := public.bf_care_level_reward_roll(target_user);
            if reward_value is not null then
              insert into public.bf_care_level_reward_preloads(user_id, card_id, reward_level, reward)
              values(target_user, pet.card_id, v_claim_level, reward_value)
              on conflict(user_id, card_id, reward_level) do nothing;
              if found then preloaded := preloaded + 1; end if;
            end if;
          end if;

          remaining_xp := remaining_xp - needed_xp;
          current_level := v_claim_level;
        end loop;
      end loop;
    end if;

    update public.bf_care_level_preload_activity
    set last_preload_attempt_at = clock_timestamp()
    where user_id = target_user;
    attempted := attempted + 1;
  end loop;

  perform set_config('request.jwt.claim.sub', coalesce(original_subject, ''), true);

  select exists (
    select 1
    from public.bf_care_level_preload_activity activity
    where activity.last_active_at >= clock_timestamp() - interval '24 hours'
      and (
        activity.last_preload_attempt_at is null
        or activity.last_preload_attempt_at < clock_timestamp() - interval '1 hour'
      )
      and (
        exists(select 1 from public.bf_care_active active where active.user_id = activity.user_id and active.card_id is not null)
        or exists(select 1 from public.bf_care_pet_slots slot where slot.user_id = activity.user_id)
      )
  ) into has_more;

  return jsonb_build_object(
    'attempted', attempted,
    'preloaded', preloaded,
    'has_more', has_more,
    'max_users', max_users
  );
end
$$;
revoke all on function public.bf_preload_recent_care_level_rewards(integer) from public, anon, authenticated;
grant execute on function public.bf_preload_recent_care_level_rewards(integer) to service_role;

-- Keep the original claim path as a fallback when a preload is absent or
-- becomes invalid before the player claims the level.
alter function public.bf_care_level_loot(uuid, uuid) rename to bf_care_level_loot_before_preloads;

create or replace function public.bf_care_level_loot(p_user uuid, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pet_card uuid;
  v_reward_level bigint;
  prepared jsonb;
  reward_kind text;
  crate_key text;
  crate_config jsonb;
  animal public.bf_animal_catalog;
  owned_card public.cards;
  previous_level integer;
  next_level integer;
begin
  if p_user is distinct from auth.uid() or p_request is null then
    raise exception 'Invalid level reward';
  end if;

  select active.card_id into pet_card
  from public.bf_care_active active
  where active.user_id = p_user;
  select companion.level into v_reward_level
  from public.bf_companions companion
  where companion.user_id = p_user and companion.card_id = pet_card;
  if pet_card is null or v_reward_level is null then
    return public.bf_care_level_loot_before_preloads(p_user, p_request);
  end if;

  select preload.reward into prepared
  from public.bf_care_level_reward_preloads preload
  where preload.user_id = p_user
    and preload.card_id = pet_card
    and preload.reward_level = v_reward_level
  for update;
  if not found then
    return public.bf_care_level_loot_before_preloads(p_user, p_request);
  end if;

  reward_kind := prepared->>'kind';
  if reward_kind = 'crate' then
    crate_key := prepared->>'crate_key';
    crate_config := public.bf_crate_config(crate_key);
    if crate_key is null or not coalesce((crate_config->>'available')::boolean, false) then
      delete from public.bf_care_level_reward_preloads
      where user_id = p_user and card_id = pet_card and reward_level = v_reward_level;
      return public.bf_care_level_loot_before_preloads(p_user, p_request);
    end if;
  elsif reward_kind = 'card' then
    begin
      select * into animal
      from public.bf_illustrated_reward_pool(p_user)
      where id = (prepared->>'catalog_id')::uuid;
    exception when invalid_text_representation then
      animal.id := null;
    end;
    if animal.id is null then
      delete from public.bf_care_level_reward_preloads
      where user_id = p_user and card_id = pet_card and reward_level = v_reward_level;
      return public.bf_care_level_loot_before_preloads(p_user, p_request);
    end if;
  elsif reward_kind is null or reward_kind not in ('fusion_cell', 'account_xp', 'coins') then
    delete from public.bf_care_level_reward_preloads
    where user_id = p_user and card_id = pet_card and reward_level = v_reward_level;
    return public.bf_care_level_loot_before_preloads(p_user, p_request);
  end if;

  delete from public.bf_care_level_reward_preloads
  where user_id = p_user and card_id = pet_card and reward_level = v_reward_level;

  if reward_kind = 'fusion_cell' then
    update public.bf_care_wallets set fusion_cells = fusion_cells + 1 where user_id = p_user;
    return jsonb_build_object('kind', 'fusion_cell', 'cells', 1, 'message', 'Level up! You earned 1 Fusion Cell.');
  elsif reward_kind = 'crate' then
    insert into public.bf_crate_inventory as inventory(user_id, crate_key, quantity)
    values(p_user, crate_key, 1)
    on conflict(user_id, crate_key) do update
      set quantity = inventory.quantity + 1, updated_at = clock_timestamp();
    return jsonb_build_object(
      'kind', 'crate',
      'crate_key', crate_key,
      'message', 'Level up! You earned a free ' || (crate_config->>'name') || '. It is waiting in your unopened crates.'
    );
  elsif reward_kind = 'account_xp' then
    select level into previous_level from public.profiles where id = p_user for update;
    perform set_config('bf.reward_match_id', '', true);
    perform set_config('bf.reward_room_id', '', true);
    update public.profiles
    set total_xp = total_xp + 250, level = public.level_for_xp(total_xp + 250)
    where id = p_user returning level into next_level;
    return jsonb_build_object(
      'kind', 'account_xp',
      'account_xp', 250,
      'level_before', previous_level,
      'level_after', next_level,
      'message', 'Level up! You earned 250 account XP.'
    );
  elsif reward_kind = 'coins' then
    perform public.bf_credit_coins(
      p_user,
      'care:level:' || p_request,
      'care',
      250,
      case
        when prepared ? 'fallback' then jsonb_build_object('request_id', p_request, 'fallback', prepared->>'fallback')
        else jsonb_build_object('request_id', p_request)
      end
    );
    return jsonb_build_object(
      'kind', 'coins',
      'coins', 250,
      'message', case
        when prepared ? 'fallback' then 'No illustrated card was available, so you earned 250 coins instead.'
        else 'Level up! You earned 250 coins.'
      end
    );
  end if;

  select * into owned_card
  from public.cards
  where owner_id = p_user and source_catalog_id = animal.id
  for update;
  if owned_card.id is null then
    insert into public.cards(owner_id, name, element, power, category, rarity, source_catalog_id, species, art_seed, description)
    values(p_user, animal.name, animal.element, animal.power, 'Animal', animal.rarity, animal.id, animal.species, animal.art_seed, 'Earned through a Care Den level-up.')
    returning * into owned_card;
  else
    update public.cards set copies = copies + 1 where id = owned_card.id returning * into owned_card;
  end if;
  return jsonb_build_object(
    'kind', 'card',
    'card', to_jsonb(owned_card) || jsonb_build_object(
      'shared_name', animal.name,
      'shared_image_path', (select art.image_path from public.bf_shared_defaults art where art.identity = 'animal:' || animal.id::text)
    ),
    'message', 'Level up! You found ' || animal.name || '.'
  );
end
$$;
revoke all on function public.bf_care_level_loot(uuid, uuid) from public, anon, authenticated;
revoke all on function public.bf_care_level_loot_before_preloads(uuid, uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
