begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

create table if not exists public.bf_card_showcase_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  card_id uuid references public.cards(id) on delete set null,
  request_id uuid not null,
  status text not null default 'active'
    check (status in ('active', 'removed', 'expired')),
  listed_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  removed_at timestamptz,
  unique (owner_id, request_id),
  check (expires_at = listed_at + interval '7 days')
);

create unique index if not exists bf_card_showcase_one_active_per_owner
  on public.bf_card_showcase_listings(owner_id)
  where status = 'active';
create index if not exists bf_card_showcase_active_listing_order
  on public.bf_card_showcase_listings(listed_at desc, id)
  where status = 'active';

create table if not exists public.bf_card_showcase_daily_slots (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  listing_day date not null,
  listing_id uuid not null references public.bf_card_showcase_listings(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, listing_day),
  unique (listing_id)
);

create table if not exists public.bf_card_showcase_likes (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.bf_card_showcase_listings(id) on delete cascade,
  liker_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  unique (listing_id, liker_id)
);
create index if not exists bf_card_showcase_likes_listing_day
  on public.bf_card_showcase_likes(listing_id, created_at desc);

create table if not exists public.bf_card_showcase_medal_events (
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_key text not null,
  like_id uuid not null references public.bf_card_showcase_likes(id) on delete cascade,
  listing_id uuid not null references public.bf_card_showcase_listings(id) on delete cascade,
  amount integer not null check (amount > 0),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, event_key)
);

alter table public.bf_card_showcase_listings enable row level security;
alter table public.bf_card_showcase_daily_slots enable row level security;
alter table public.bf_card_showcase_likes enable row level security;
alter table public.bf_card_showcase_medal_events enable row level security;
revoke all on public.bf_card_showcase_listings, public.bf_card_showcase_daily_slots,
  public.bf_card_showcase_likes, public.bf_card_showcase_medal_events
  from public, anon, authenticated;

alter table public.bf_coin_events
  drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events
  add constraint bf_coin_events_kind_check check (
    kind = 'multiplayer_bonus'
    or kind = any (array[
      'match','level','hourly','daily','crate','minigame','care','admin',
      'paid_store','bible','market','trade','supporter','raffle',
      'trophy_purchase','quest','trophy_upgrade','trophy_upgrade_refund',
      'complex_roguelite','card_showcase'
    ]::text[])
  );

create or replace function public.bf_card_showcase_card_snapshot(
  p_card uuid,
  p_owner uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select jsonb_build_object(
    'id', c.id,
    'name', coalesce(nullif(trim(c.shared_name), ''), c.name),
    'nickname', case when nullif(trim(c.shared_name), '') is not null
      and c.shared_name is distinct from c.name then c.name else null end,
    'species', coalesce(animal.species, c.species),
    'scientific_name', animal.scientific_name,
    'element', c.element,
    'secondary_element', c.secondary_element,
    'tertiary_element', c.tertiary_element,
    'category', c.category,
    'rarity', c.rarity,
    'power', c.power,
    'is_golden', coalesce(c.is_golden, false),
    'is_monochrome', coalesce(c.is_monochrome, false),
    'standalone_variant_id', c.standalone_variant_id,
    'art_seed', c.art_seed,
    'crop_x', c.crop_x,
    'crop_y', c.crop_y,
    'crop_zoom', c.crop_zoom,
    'shared_image_path', c.shared_image_path,
    'cosmetics', coalesce(public.bf_card_cosmetics(c.id), '{}'::jsonb)
  )
  from public.cards c
  left join public.bf_animal_catalog animal on animal.id = c.source_catalog_id
  where c.id = p_card and c.owner_id = p_owner and c.copies > 0
$function$;

revoke all on function public.bf_card_showcase_card_snapshot(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.bf_card_showcase_page(
  p_sort text default 'most_liked',
  p_page integer default 1,
  p_page_size integer default 20,
  p_seed integer default 0
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  now_at timestamptz := clock_timestamp();
  today_eastern date := (now_at at time zone 'America/New_York')::date;
  next_eastern_midnight timestamptz;
  total_entries bigint;
  page_entries jsonb;
  own_listing jsonb;
  can_list boolean;
  next_listing_at timestamptz;
begin
  if uid is null then raise exception 'Sign in to view the card showcase'; end if;
  if coalesce(p_sort, '') not in ('most_liked', 'random', 'newest', 'rising')
    or p_page is null or p_page < 1 or p_page > 100000
    or p_page_size not in (10, 20)
    or p_seed is null then
    raise exception 'Choose valid card showcase filters';
  end if;

  next_eastern_midnight :=
    ((today_eastern + 1)::timestamp at time zone 'America/New_York');

  with active as materialized (
    select
      listing.id as listing_id,
      listing.owner_id,
      profile.username,
      listing.card_id,
      listing.listed_at,
      listing.expires_at,
      (select count(*) from public.bf_card_showcase_likes likes
        where likes.listing_id = listing.id)::bigint as likes_count,
      (select count(*) from public.bf_card_showcase_likes likes
        where likes.listing_id = listing.id
          and likes.created_at >= (today_eastern::timestamp at time zone 'America/New_York')
          and likes.created_at < next_eastern_midnight)::bigint as likes_today,
      exists (
        select 1 from public.bf_card_showcase_likes likes
        where likes.listing_id = listing.id and likes.liker_id = uid
      ) as liked_by_me
    from public.bf_card_showcase_listings listing
    join public.profiles profile on profile.id = listing.owner_id
    where listing.status = 'active'
      and listing.expires_at > now_at
      and exists (
        select 1 from public.cards card
        where card.id = listing.card_id
          and card.owner_id = listing.owner_id
          and card.copies > 0
      )
      and not public.bf_trade_card_cosmetics_locked(listing.owner_id, listing.card_id)
  ), page as (
    select active.*,
      row_number() over (
        order by
          case when p_sort = 'most_liked' then active.likes_count end desc,
          case when p_sort = 'rising' then active.likes_today end desc,
          case when p_sort = 'newest' then active.listed_at end desc,
          case when p_sort = 'random'
            then hashtextextended(active.listing_id::text || ':' || p_seed::text, 0) end,
          active.listed_at desc,
          active.listing_id
      ) as position
    from active
    order by
      case when p_sort = 'most_liked' then active.likes_count end desc,
      case when p_sort = 'rising' then active.likes_today end desc,
      case when p_sort = 'newest' then active.listed_at end desc,
      case when p_sort = 'random'
        then hashtextextended(active.listing_id::text || ':' || p_seed::text, 0) end,
      active.listed_at desc,
      active.listing_id
    limit p_page_size
    offset (p_page - 1) * p_page_size
  )
  select
    (select count(*) from active),
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'listing_id', page.listing_id,
          'owner_id', page.owner_id,
          'username', page.username,
          'listed_at', page.listed_at,
          'expires_at', page.expires_at,
          'likes_count', page.likes_count,
          'likes_today', page.likes_today,
          'liked_by_me', page.liked_by_me,
          'is_mine', page.owner_id = uid,
          'card', public.bf_card_showcase_card_snapshot(page.card_id, page.owner_id)
        )
        order by page.position
      )
      from page
    ), '[]'::jsonb)
  into total_entries, page_entries;

  select jsonb_build_object(
    'listing_id', listing.id,
    'card_id', listing.card_id,
    'listed_at', listing.listed_at,
    'expires_at', listing.expires_at,
    'likes_count', (select count(*) from public.bf_card_showcase_likes likes
      where likes.listing_id = listing.id),
    'likes_today', (select count(*) from public.bf_card_showcase_likes likes
      where likes.listing_id = listing.id
        and likes.created_at >= (today_eastern::timestamp at time zone 'America/New_York')
        and likes.created_at < next_eastern_midnight),
    'card', public.bf_card_showcase_card_snapshot(listing.card_id, listing.owner_id)
  )
  into own_listing
  from public.bf_card_showcase_listings listing
  where listing.owner_id = uid
    and listing.status = 'active'
    and listing.expires_at > now_at
  order by listing.listed_at desc, listing.id
  limit 1;

  can_list :=
    own_listing is null
    and not exists (
      select 1 from public.bf_card_showcase_daily_slots slot
      where slot.owner_id = uid and slot.listing_day = today_eastern
    );
  if not can_list and own_listing is null then
    next_listing_at := next_eastern_midnight;
  else
    next_listing_at := null;
  end if;

  return jsonb_build_object(
    'entries', page_entries,
    'page', p_page,
    'page_size', p_page_size,
    'total_entries', total_entries,
    'total_pages', greatest(1, ceil(total_entries::numeric / p_page_size)::integer),
    'sort', p_sort,
    'seed', p_seed,
    'my_listing', own_listing,
    'can_list', can_list,
    'next_listing_at', next_listing_at
  );
end
$function$;

create or replace function public.bf_card_showcase_list(
  p_card uuid,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  now_at timestamptz := clock_timestamp();
  today_eastern date := (now_at at time zone 'America/New_York')::date;
  existing public.bf_card_showcase_listings;
  card_row public.cards;
  listing public.bf_card_showcase_listings;
begin
  if uid is null then raise exception 'Sign in to list a card'; end if;
  if p_card is null or p_request_id is null then
    raise exception 'Choose a card and retry-safe listing request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('trade-owner:' || uid::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('card-showcase-owner:' || uid::text, 0));

  select * into existing
  from public.bf_card_showcase_listings
  where owner_id = uid and request_id = p_request_id;
  if found then
    if existing.card_id is distinct from p_card then
      raise exception 'This listing request belongs to a different card';
    end if;
    if existing.status = 'active' and existing.expires_at <= now_at then
      update public.bf_card_showcase_listings
      set status = 'expired', removed_at = coalesce(removed_at, now_at)
      where id = existing.id
      returning * into existing;
    end if;
    return jsonb_build_object(
      'status', existing.status,
      'listing_id', existing.id,
      'card_id', existing.card_id,
      'listed_at', existing.listed_at,
      'expires_at', existing.expires_at
    );
  end if;

  update public.bf_card_showcase_listings
  set status = 'expired', removed_at = coalesce(removed_at, now_at)
  where owner_id = uid and status = 'active' and expires_at <= now_at;

  if exists (
    select 1 from public.bf_card_showcase_listings
    where owner_id = uid and status = 'active'
  ) then
    raise exception 'Remove your current card listing before adding another';
  end if;
  if exists (
    select 1 from public.bf_card_showcase_daily_slots
    where owner_id = uid and listing_day = today_eastern
  ) then
    raise exception 'You can list one card per Eastern day';
  end if;

  select * into card_row
  from public.cards
  where id = p_card and owner_id = uid and copies > 0
  for update;
  if not found then raise exception 'Choose a card from your collection'; end if;
  if public.bf_trade_card_cosmetics_locked(uid, p_card) then
    raise exception 'This card is locked while it is in a trade';
  end if;

  insert into public.bf_card_showcase_listings(
    owner_id, card_id, request_id, listed_at, expires_at
  ) values (
    uid, p_card, p_request_id, now_at, now_at + interval '7 days'
  )
  returning * into listing;

  insert into public.bf_card_showcase_daily_slots(owner_id, listing_day, listing_id)
  values (uid, today_eastern, listing.id);

  return jsonb_build_object(
    'status', 'listed',
    'listing_id', listing.id,
    'card_id', listing.card_id,
    'listed_at', listing.listed_at,
    'expires_at', listing.expires_at
  );
end
$function$;

create or replace function public.bf_card_showcase_remove(p_listing uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  listing public.bf_card_showcase_listings;
begin
  if uid is null then raise exception 'Sign in to remove a card listing'; end if;
  if p_listing is null then raise exception 'Choose a card listing to remove'; end if;

  perform pg_advisory_xact_lock(hashtextextended('card-showcase-owner:' || uid::text, 0));
  select * into listing
  from public.bf_card_showcase_listings
  where id = p_listing and owner_id = uid
  for update;
  if not found then raise exception 'This card listing is unavailable'; end if;

  if listing.status = 'active' then
    update public.bf_card_showcase_listings
    set status = case when expires_at <= clock_timestamp() then 'expired' else 'removed' end,
        removed_at = coalesce(removed_at, clock_timestamp())
    where id = listing.id;
  end if;
  return jsonb_build_object('status', 'removed', 'listing_id', listing.id);
end
$function$;

create or replace function public.bf_card_showcase_like(p_listing uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  listing public.bf_card_showcase_listings;
  like_id uuid;
  liked_rows integer;
  liker_ids uuid[];
  inserted_rows integer;
  owner_medal_key text;
  liker_medal_key text;
  owner_gem_key text;
  liker_gem_key text;
begin
  if uid is null then raise exception 'Sign in to like a card'; end if;
  if p_listing is null then raise exception 'Choose a card to like'; end if;

  select * into listing
  from public.bf_card_showcase_listings
  where id = p_listing and status = 'active' and expires_at > clock_timestamp()
  for update;
  if not found then raise exception 'This card is no longer in the showcase'; end if;
  if listing.owner_id = uid then raise exception 'You cannot like your own card'; end if;
  if not exists (
    select 1 from public.cards card
    where card.id = listing.card_id
      and card.owner_id = listing.owner_id
      and card.copies > 0
  ) then
    raise exception 'This card is no longer available to like';
  end if;

  insert into public.bf_card_showcase_likes(listing_id, liker_id)
  values (listing.id, uid)
  on conflict (listing_id, liker_id) do nothing
  returning id into like_id;

  if like_id is null then
    select count(*) into liked_rows
    from public.bf_card_showcase_likes
    where listing_id = listing.id;
    return jsonb_build_object(
      'status', 'already_liked',
      'listing_id', listing.id,
      'likes_count', liked_rows,
      'liker_rewards', null,
      'owner_rewards', null
    );
  end if;

  liker_ids := array[uid, listing.owner_id];

  -- Keep every account and wallet lock in a stable order for cross-likes.
  perform profile.id from public.profiles profile
  where profile.id = any(liker_ids)
  order by profile.id
  for update;

  insert into public.bf_wallets(user_id)
  select distinct selected.user_id
  from unnest(liker_ids) as selected(user_id)
  order by selected.user_id
  on conflict do nothing;
  perform wallet.user_id from public.bf_wallets wallet
  where wallet.user_id = any(liker_ids)
  order by wallet.user_id
  for update;

  insert into public.bf_care_decathlon_medals(user_id, balance)
  select distinct selected.user_id, 0
  from unnest(liker_ids) as selected(user_id)
  order by selected.user_id
  on conflict do nothing;
  perform medals.user_id from public.bf_care_decathlon_medals medals
  where medals.user_id = any(liker_ids)
  order by medals.user_id
  for update;

  insert into public.bf_trophy_wars_gems(user_id, balance)
  select distinct selected.user_id, 0
  from unnest(liker_ids) as selected(user_id)
  order by selected.user_id
  on conflict do nothing;
  perform gems.user_id from public.bf_trophy_wars_gems gems
  where gems.user_id = any(liker_ids)
  order by gems.user_id
  for update;

  perform public.bf_credit_coins(
    uid,
    'card-showcase-like:' || like_id::text || ':liker',
    'card_showcase',
    50::bigint,
    jsonb_build_object(
      'fixed_coin_reward', true,
      'source', 'card_showcase_like',
      'listing_id', listing.id,
      'like_id', like_id,
      'role', 'liker'
    )
  );
  perform public.bf_credit_coins(
    listing.owner_id,
    'card-showcase-like:' || like_id::text || ':owner',
    'card_showcase',
    100::bigint,
    jsonb_build_object(
      'fixed_coin_reward', true,
      'source', 'card_showcase_like',
      'listing_id', listing.id,
      'like_id', like_id,
      'role', 'owner'
    )
  );

  liker_medal_key := 'card-showcase-like:' || like_id::text || ':liker';
  owner_medal_key := 'card-showcase-like:' || like_id::text || ':owner';
  insert into public.bf_card_showcase_medal_events(
    user_id, event_key, like_id, listing_id, amount, details
  ) values
    (uid, liker_medal_key, like_id, listing.id, 50,
      jsonb_build_object('role', 'liker', 'source', 'card_showcase_like')),
    (listing.owner_id, owner_medal_key, like_id, listing.id, 100,
      jsonb_build_object('role', 'owner', 'source', 'card_showcase_like'))
  on conflict (user_id, event_key) do nothing;
  get diagnostics inserted_rows = row_count;
  if inserted_rows <> 2 then raise exception 'Card showcase medal receipt already exists'; end if;

  update public.bf_care_decathlon_medals medals
  set balance = medals.balance + case
      when medals.user_id = uid then 50 else 100 end,
      updated_at = clock_timestamp()
  where medals.user_id = any(liker_ids);

  liker_gem_key := 'card-showcase-like:' || like_id::text || ':liker';
  owner_gem_key := 'card-showcase-like:' || like_id::text || ':owner';
  insert into public.bf_trophy_wars_gem_events(user_id, event_key, amount, details)
  values
    (uid, liker_gem_key, 50, jsonb_build_object(
      'role', 'liker', 'source', 'card_showcase_like', 'listing_id', listing.id, 'like_id', like_id
    )),
    (listing.owner_id, owner_gem_key, 100, jsonb_build_object(
      'role', 'owner', 'source', 'card_showcase_like', 'listing_id', listing.id, 'like_id', like_id
    ))
  on conflict (user_id, event_key) do nothing;
  get diagnostics inserted_rows = row_count;
  if inserted_rows <> 2 then raise exception 'Card showcase gem receipt already exists'; end if;

  update public.bf_trophy_wars_gems gems
  set balance = gems.balance + case
      when gems.user_id = uid then 50 else 100 end,
      updated_at = clock_timestamp()
  where gems.user_id = any(liker_ids);

  select count(*) into liked_rows
  from public.bf_card_showcase_likes
  where listing_id = listing.id;

  return jsonb_build_object(
    'status', 'liked',
    'listing_id', listing.id,
    'likes_count', liked_rows,
    'liker_rewards', jsonb_build_object('coins', 50, 'medals', 50, 'gems', 50),
    'owner_rewards', jsonb_build_object('coins', 100, 'medals', 100, 'gems', 100)
  );
end
$function$;

revoke all on function public.bf_card_showcase_page(text, integer, integer, integer)
  from public, anon;
grant execute on function public.bf_card_showcase_page(text, integer, integer, integer)
  to authenticated;
revoke all on function public.bf_card_showcase_list(uuid, uuid)
  from public, anon;
grant execute on function public.bf_card_showcase_list(uuid, uuid)
  to authenticated;
revoke all on function public.bf_card_showcase_remove(uuid)
  from public, anon;
grant execute on function public.bf_card_showcase_remove(uuid)
  to authenticated;
revoke all on function public.bf_card_showcase_like(uuid)
  from public, anon;
grant execute on function public.bf_card_showcase_like(uuid)
  to authenticated;

notify pgrst, 'reload schema';
commit;
