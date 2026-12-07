begin;
set local lock_timeout = '5s';

create table public.bf_treasure_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 60),
  rarity text not null check (rarity = any (array[
    'common','uncommon','rare','epic','legendary','mythical','one_of_one'
  ]::text[])),
  image_path text not null,
  sell_value integer not null check (sell_value > 0),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index bf_treasure_catalog_drop_pool
  on public.bf_treasure_catalog(rarity, id) where active;

create table public.bf_treasure_inventory (
  user_id uuid not null references public.profiles(id) on delete cascade,
  treasure_id uuid not null references public.bf_treasure_catalog(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  acquired_at timestamptz not null default clock_timestamp(),
  primary key (user_id, treasure_id)
);
create index bf_treasure_inventory_public_profile
  on public.bf_treasure_inventory(user_id, treasure_id) where quantity > 0;

-- A claim remains permanently recorded even if its owner sells the item.
-- This ensures a globally unique 1/1 can never be awarded a second time.
create table public.bf_treasure_one_of_one_claims (
  treasure_id uuid primary key references public.bf_treasure_catalog(id) on delete restrict,
  user_id uuid not null,
  request_id uuid not null,
  claimed_at timestamptz not null default clock_timestamp()
);

create table public.bf_care_treasure_receipts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  exploration_id text not null,
  treasures jsonb not null default '[]'::jsonb check (jsonb_typeof(treasures) = 'array'),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id)
);

create table public.bf_treasure_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  slot smallint not null check (slot between 1 and 5),
  treasure_id uuid not null references public.bf_treasure_catalog(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, slot),
  unique (user_id, treasure_id)
);

create table public.bf_treasure_sell_receipts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  treasure_id uuid not null references public.bf_treasure_catalog(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id)
);

alter table public.bf_treasure_catalog enable row level security;
alter table public.bf_treasure_inventory enable row level security;
alter table public.bf_treasure_one_of_one_claims enable row level security;
alter table public.bf_care_treasure_receipts enable row level security;
alter table public.bf_treasure_favorites enable row level security;
alter table public.bf_treasure_sell_receipts enable row level security;

revoke all on public.bf_treasure_catalog, public.bf_treasure_inventory,
  public.bf_treasure_one_of_one_claims, public.bf_care_treasure_receipts,
  public.bf_treasure_favorites, public.bf_treasure_sell_receipts
  from public, anon, authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('care-treasures', 'care-treasures', true, 8388608, array['image/png'])
on conflict (id) do update
set public = true, file_size_limit = 8388608, allowed_mime_types = array['image/png'];

drop policy if exists bf_care_treasure_public_read on storage.objects;
create policy bf_care_treasure_public_read on storage.objects for select to public
  using (bucket_id = 'care-treasures');

drop policy if exists bf_care_treasure_admin_insert on storage.objects;
create policy bf_care_treasure_admin_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'care-treasures'
    and (storage.foldername(name))[1] = 'admin'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.bf_is_admin()
  );

drop policy if exists bf_care_treasure_admin_update on storage.objects;
create policy bf_care_treasure_admin_update on storage.objects for update to authenticated
  using (
    bucket_id = 'care-treasures'
    and (storage.foldername(name))[1] = 'admin'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.bf_is_admin()
  )
  with check (
    bucket_id = 'care-treasures'
    and (storage.foldername(name))[1] = 'admin'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.bf_is_admin()
  );

drop policy if exists bf_care_treasure_admin_delete on storage.objects;
create policy bf_care_treasure_admin_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'care-treasures'
    and (storage.foldername(name))[1] = 'admin'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.bf_is_admin()
  );

create function public.bf_care_treasure_trip_chance(p_tier text, p_minutes integer)
returns integer
language plpgsql immutable
set search_path = public, pg_temp
as $$
begin
  if p_tier is null then
    return case
      when p_minutes <= 10 then 5
      when p_minutes <= 30 then 10
      when p_minutes <= 60 then 15
      when p_minutes <= 120 then 20
      when p_minutes <= 180 then 25
      when p_minutes <= 240 then 30
      when p_minutes <= 300 then 35
      when p_minutes <= 360 then 40
      when p_minutes <= 420 then 45
      else 50
    end;
  end if;
  case p_tier
    when 'short' then return 5;
    when 'long' then return 10;
    when 'deep' then return 15;
    when 'level_40' then return 20;
    when 'level_50' then return 25;
    when 'level_60' then return 30;
    when 'level_70' then return 35;
    when 'level_80' then return 40;
    when 'level_90' then return 45;
    when 'level_100' then return 50;
    else raise exception 'Unknown Care Den exploration tier';
  end case;
end
$$;

create function public.bf_care_treasure_award(
  p_user uuid,
  p_request_id uuid,
  p_exploration_id text,
  p_tier text,
  p_minutes integer,
  p_treasure_roll numeric,
  p_rarity_roll numeric,
  p_one_of_one_roll numeric
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  saved public.bf_care_treasure_receipts;
  selected public.bf_treasure_catalog;
  wild_weights integer[];
  rarity_names text[] := array['common','uncommon','rare','epic','mythical','legendary'];
  selected_rarity text;
  total_weight integer := 0;
  roll_weight integer;
  cumulative_weight integer := 0;
  rarity_index integer;
  trip_chance integer;
  result_treasures jsonb := '[]'::jsonb;
begin
  if p_user is null or p_request_id is null or p_exploration_id is null
    or p_exploration_id = '' or p_minutes is null or p_minutes < 1 then
    raise exception 'A completed exploration receipt is required';
  end if;
  if p_treasure_roll is null or p_treasure_roll < 0 or p_treasure_roll >= 1
    or p_rarity_roll is null or p_rarity_roll < 0 or p_rarity_roll >= 1
    or p_one_of_one_roll is null or p_one_of_one_roll < 0 or p_one_of_one_roll >= 1 then
    raise exception 'Invalid treasure roll';
  end if;

  select * into saved
  from public.bf_care_treasure_receipts
  where user_id = p_user and request_id = p_request_id;
  if found then
    if saved.exploration_id <> p_exploration_id then
      raise exception 'This reward receipt belongs to a different exploration';
    end if;
    return saved.treasures;
  end if;

  trip_chance := public.bf_care_treasure_trip_chance(p_tier, p_minutes);
  if p_treasure_roll < trip_chance::numeric / 100 then
    select rarity_weights into wild_weights
    from public.bf_crate_types
    where key = 'wild';
    if wild_weights is null or cardinality(wild_weights) <> 6 then
      raise exception 'Wild Pack rarity odds are unavailable';
    end if;

    for rarity_index in 1..6 loop
      if coalesce(wild_weights[rarity_index], 0) > 0 and exists (
        select 1 from public.bf_treasure_catalog catalog
        where catalog.active and catalog.rarity = rarity_names[rarity_index]
      ) then
        total_weight := total_weight + wild_weights[rarity_index];
      end if;
    end loop;

    if total_weight > 0 then
      roll_weight := floor(p_rarity_roll * total_weight)::integer + 1;
      cumulative_weight := 0;
      for rarity_index in 1..6 loop
        if coalesce(wild_weights[rarity_index], 0) > 0 and exists (
          select 1 from public.bf_treasure_catalog catalog
          where catalog.active and catalog.rarity = rarity_names[rarity_index]
        ) then
          cumulative_weight := cumulative_weight + wild_weights[rarity_index];
          if roll_weight <= cumulative_weight then
            selected_rarity := rarity_names[rarity_index];
            exit;
          end if;
        end if;
      end loop;

      select * into selected
      from public.bf_treasure_catalog catalog
      where catalog.active and catalog.rarity = selected_rarity
      order by random()
      limit 1;
      if selected.id is not null then
        insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
        values (p_user, selected.id, 1)
        on conflict (user_id, treasure_id) do update
          set quantity = public.bf_treasure_inventory.quantity + 1,
              acquired_at = clock_timestamp();
        result_treasures := result_treasures || jsonb_build_array(jsonb_build_object(
          'id', selected.id, 'name', selected.name, 'rarity', selected.rarity,
          'image_path', selected.image_path, 'quantity', 1, 'is_one_of_one', false
        ));
      end if;
    end if;
  end if;

  if p_one_of_one_roll < 0.001 then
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
      values (selected.id, p_user, p_request_id);
      insert into public.bf_treasure_inventory(user_id, treasure_id, quantity)
      values (p_user, selected.id, 1)
      on conflict (user_id, treasure_id) do update
        set quantity = public.bf_treasure_inventory.quantity + 1,
            acquired_at = clock_timestamp();
      result_treasures := result_treasures || jsonb_build_array(jsonb_build_object(
        'id', selected.id, 'name', selected.name, 'rarity', selected.rarity,
        'image_path', selected.image_path, 'quantity', 1, 'is_one_of_one', true
      ));
    end if;
  end if;

  insert into public.bf_care_treasure_receipts(user_id, request_id, exploration_id, treasures)
  values (p_user, p_request_id, p_exploration_id, result_treasures)
  on conflict (user_id, request_id) do nothing;

  select * into saved
  from public.bf_care_treasure_receipts
  where user_id = p_user and request_id = p_request_id;
  if saved.exploration_id <> p_exploration_id then
    raise exception 'This reward receipt belongs to a different exploration';
  end if;
  return saved.treasures;
end
$$;

alter function public.bf_care_exploration_action(text, jsonb)
  rename to bf_care_exploration_action_before_treasures;
revoke all on function public.bf_care_exploration_action_before_treasures(text, jsonb)
  from public, anon, authenticated;

create function public.bf_care_exploration_action(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  req uuid := (p_payload->>'request_id')::uuid;
  task_value text := coalesce(p_payload->>'task_id', '');
  started_trip jsonb;
  result jsonb;
  event_value jsonb;
  treasure_value jsonb;
begin
  if p_action <> 'finish_explore' then
    return public.bf_care_exploration_action_before_treasures(p_action, p_payload);
  end if;

  if uid is not null and req is not null then
    select slot.exploration into started_trip
    from public.bf_care_pet_slots slot
    where slot.user_id = uid and slot.exploration->>'id' = task_value;
  end if;

  result := public.bf_care_exploration_action_before_treasures(p_action, p_payload);
  event_value := result->'event';

  if uid is null or req is null or jsonb_typeof(event_value) is distinct from 'object'
    or event_value->>'kind' = 'injury' then
    return result;
  end if;

  select receipt.treasures into treasure_value
  from public.bf_care_treasure_receipts receipt
  where receipt.user_id = uid and receipt.request_id = req;

  if not found and started_trip is not null then
    treasure_value := public.bf_care_treasure_award(
      uid, req, task_value, started_trip->>'tier',
      (started_trip->>'minutes')::integer, random(), random(), random()
    );
  end if;

  if treasure_value is null then
    return result;
  end if;

  event_value := event_value || jsonb_build_object('treasures', treasure_value);
  update public.bf_care_receipts
  set event = event_value
  where user_id = uid and request_id = req;

  return jsonb_set(result, '{event}', event_value, true);
end
$$;

create function public.bf_treasure_state()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to view your treasures'; end if;
  return jsonb_build_object(
    'owned', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', catalog.id, 'name', catalog.name, 'rarity', catalog.rarity,
        'image_path', catalog.image_path, 'sell_value', catalog.sell_value,
        'active', catalog.active, 'created_at', catalog.created_at,
        'quantity', inventory.quantity, 'acquired_at', inventory.acquired_at
      ) order by catalog.rarity, catalog.name, catalog.id)
      from public.bf_treasure_inventory inventory
      join public.bf_treasure_catalog catalog on catalog.id = inventory.treasure_id
      where inventory.user_id = uid and inventory.quantity > 0
    ), '[]'::jsonb),
    'favorite_ids', coalesce((
      select jsonb_agg(favorite.treasure_id order by favorite.slot)
      from public.bf_treasure_favorites favorite
      where favorite.user_id = uid
        and exists (
          select 1 from public.bf_treasure_inventory inventory
          where inventory.user_id = uid
            and inventory.treasure_id = favorite.treasure_id
            and inventory.quantity > 0
        )
    ), '[]'::jsonb)
  );
end
$$;

create function public.bf_treasure_set_favorites(p_treasure_ids uuid[])
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  ids uuid[] := coalesce(p_treasure_ids, '{}'::uuid[]);
begin
  if uid is null then raise exception 'Sign in to update your treasure showcase'; end if;
  if cardinality(ids) > 5 then raise exception 'Choose up to five favorite treasures'; end if;
  if cardinality(ids) <> (select count(distinct selected.id) from unnest(ids) as selected(id)) then
    raise exception 'A treasure can only appear once on your showcase';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('trade-owner:' || uid::text, 0));
  if exists (
    select 1 from unnest(ids) as selected(id)
    where not exists (
      select 1 from public.bf_treasure_inventory inventory
      where inventory.user_id = uid and inventory.treasure_id = selected.id and inventory.quantity > 0
    )
  ) then
    raise exception 'You can only feature treasures in your collection';
  end if;

  delete from public.bf_treasure_favorites where user_id = uid;
  insert into public.bf_treasure_favorites(user_id, slot, treasure_id)
  select uid, selected.ordinality::smallint, selected.id
  from unnest(ids) with ordinality as selected(id, ordinality);
  return jsonb_build_object('favorite_ids', to_jsonb(ids));
end
$$;

create function public.bf_treasure_profile_showcase(p_profile uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', catalog.id, 'name', catalog.name, 'rarity', catalog.rarity,
    'image_path', catalog.image_path
  ) order by favorite.slot), '[]'::jsonb)
  from public.bf_treasure_favorites favorite
  join public.bf_treasure_inventory inventory
    on inventory.user_id = favorite.user_id
    and inventory.treasure_id = favorite.treasure_id
    and inventory.quantity > 0
  join public.bf_treasure_catalog catalog on catalog.id = favorite.treasure_id
  where favorite.user_id = p_profile
$$;

create function public.bf_treasure_sell(
  p_treasure_id uuid,
  p_quantity integer,
  p_request_id uuid
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  previous public.bf_treasure_sell_receipts;
  inventory public.bf_treasure_inventory;
  catalog public.bf_treasure_catalog;
  awarded bigint;
  remaining bigint;
  result_value jsonb;
begin
  if uid is null then raise exception 'Sign in to sell treasures'; end if;
  if p_treasure_id is null or p_request_id is null or p_quantity is null or p_quantity < 1 then
    raise exception 'Choose a treasure, quantity, and unique sale request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('trade-owner:' || uid::text, 0));
  select * into previous from public.bf_treasure_sell_receipts
  where user_id = uid and request_id = p_request_id;
  if found then
    if previous.treasure_id <> p_treasure_id or previous.quantity <> p_quantity then
      raise exception 'This sale request belongs to a different treasure or quantity';
    end if;
    return jsonb_set(previous.result, '{already_applied}', 'true'::jsonb, true);
  end if;

  select * into inventory from public.bf_treasure_inventory
  where user_id = uid and treasure_id = p_treasure_id
  for update;
  if inventory.user_id is null or inventory.quantity < p_quantity then
    raise exception 'You do not have that many copies of this treasure';
  end if;
  select * into catalog from public.bf_treasure_catalog where id = p_treasure_id;
  if catalog.id is null or catalog.sell_value < 1 then
    raise exception 'This treasure cannot be sold right now';
  end if;

  awarded := catalog.sell_value::bigint * p_quantity::bigint;
  if inventory.quantity = p_quantity then
    delete from public.bf_treasure_inventory
    where user_id = uid and treasure_id = p_treasure_id;
  else
    update public.bf_treasure_inventory
    set quantity = quantity - p_quantity
    where user_id = uid and treasure_id = p_treasure_id;
  end if;
  if not exists (
    select 1 from public.bf_treasure_inventory
    where user_id = uid and treasure_id = p_treasure_id and quantity > 0
  ) then
    delete from public.bf_treasure_favorites
    where user_id = uid and treasure_id = p_treasure_id;
  end if;

  perform public.bf_credit_coins(
    uid,
    'care-treasure-sale:' || p_request_id::text,
    'care',
    awarded,
    jsonb_build_object(
      'treasure_sale', true, 'treasure_id', p_treasure_id,
      'quantity', p_quantity, 'fixed_coin_reward', true
    )
  );
  select wallet.balance into remaining
  from public.bf_wallets wallet where wallet.user_id = uid;

  result_value := jsonb_build_object(
    'treasure_id', p_treasure_id,
    'quantity', p_quantity,
    'coins_awarded', awarded,
    'coins_remaining', coalesce(remaining, 0),
    'already_applied', false
  );
  insert into public.bf_treasure_sell_receipts(user_id, request_id, treasure_id, quantity, result)
  values (uid, p_request_id, p_treasure_id, p_quantity, result_value);
  return result_value;
end
$$;

create function public.bf_admin_treasure_list()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  return jsonb_build_object(
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', catalog.id, 'name', catalog.name, 'rarity', catalog.rarity,
        'image_path', catalog.image_path, 'sell_value', catalog.sell_value,
        'active', catalog.active, 'created_at', catalog.created_at
      ) order by catalog.created_at desc, catalog.id)
      from public.bf_treasure_catalog catalog
    ), '[]'::jsonb)
  );
end
$$;

create function public.bf_admin_treasure_save(p_payload jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  saved public.bf_treasure_catalog;
  old_item public.bf_treasure_catalog;
  item_id uuid;
  item_name text;
  item_rarity text;
  item_path text;
  item_sell_value integer;
  item_active boolean;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Invalid treasure details';
  end if;

  item_id := nullif(p_payload->>'id', '')::uuid;
  item_name := btrim(coalesce(p_payload->>'display_name', ''));
  item_rarity := p_payload->>'rarity';
  item_path := nullif(btrim(p_payload->>'image_path'), '');
  if coalesce(p_payload->>'sell_value', '') !~ '^[0-9]{1,9}$' then
    raise exception 'Set a positive coin sell value';
  end if;
  item_sell_value := (p_payload->>'sell_value')::integer;
  if p_payload ? 'active' and jsonb_typeof(p_payload->'active') is distinct from 'boolean' then
    raise exception 'Active must be true or false';
  end if;
  item_active := coalesce((p_payload->>'active')::boolean, true);

  if length(item_name) not between 1 and 60 then
    raise exception 'Treasure name must be 1 to 60 characters';
  end if;
  if item_rarity is null or item_rarity not in (
    'common','uncommon','rare','epic','legendary','mythical','one_of_one'
  ) then
    raise exception 'Choose a valid treasure rarity';
  end if;
  if item_sell_value < 1 then raise exception 'Sell value must be at least one coin'; end if;

  if item_id is not null then
    select * into old_item from public.bf_treasure_catalog
    where id = item_id for update;
    if old_item.id is null then raise exception 'Treasure not found'; end if;
    if old_item.rarity = 'one_of_one'
      and exists (
        select 1 from public.bf_treasure_one_of_one_claims claim
        where claim.treasure_id = old_item.id
      )
      and item_rarity <> 'one_of_one' then
      raise exception 'A claimed 1/1 treasure must remain 1/1';
    end if;
  end if;

  if item_path is null or item_path !~ (
    '^admin/' || auth.uid()::text || '/[a-f0-9-]{36}[.]png$'
  ) then
    raise exception 'Upload a PNG treasure image before saving';
  end if;
  if not exists (
    select 1 from storage.objects object
    where object.bucket_id = 'care-treasures'
      and object.name = item_path
      and (
        object.owner_id = auth.uid()::text
        or (old_item.id is not null and object.name = old_item.image_path)
      )
      and object.metadata->>'mimetype' = 'image/png'
      and (object.metadata->>'size')::bigint between 1 and 8388608
  ) then
    raise exception 'The uploaded treasure PNG is missing or invalid';
  end if;

  if item_id is null then
    insert into public.bf_treasure_catalog(
      name, rarity, image_path, sell_value, active, created_by
    )
    values (item_name, item_rarity, item_path, item_sell_value, item_active, auth.uid())
    returning * into saved;
  else
    update public.bf_treasure_catalog
    set name = item_name, rarity = item_rarity, image_path = item_path,
        sell_value = item_sell_value, active = item_active,
        updated_at = clock_timestamp()
    where id = item_id
    returning * into saved;
  end if;

  return jsonb_build_object(
    'id', saved.id, 'name', saved.name, 'rarity', saved.rarity,
    'image_path', saved.image_path, 'sell_value', saved.sell_value,
    'active', saved.active, 'created_at', saved.created_at
  );
end
$$;

revoke all on function public.bf_care_treasure_trip_chance(text, integer),
  public.bf_care_treasure_award(uuid, uuid, text, text, integer, numeric, numeric, numeric),
  public.bf_care_exploration_action_before_treasures(text, jsonb)
  from public, anon, authenticated;
revoke all on function public.bf_care_exploration_action(text, jsonb),
  public.bf_treasure_state(), public.bf_treasure_set_favorites(uuid[]),
  public.bf_treasure_profile_showcase(uuid), public.bf_treasure_sell(uuid, integer, uuid),
  public.bf_admin_treasure_list(), public.bf_admin_treasure_save(jsonb)
  from public, anon, authenticated;
grant execute on function public.bf_care_exploration_action(text, jsonb),
  public.bf_treasure_state(), public.bf_treasure_set_favorites(uuid[]),
  public.bf_treasure_profile_showcase(uuid), public.bf_treasure_sell(uuid, integer, uuid),
  public.bf_admin_treasure_list(), public.bf_admin_treasure_save(jsonb)
  to authenticated;

notify pgrst, 'reload schema';
commit;
