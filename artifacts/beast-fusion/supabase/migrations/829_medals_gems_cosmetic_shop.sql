begin;
set local lock_timeout = '5s';

create table if not exists public.bf_medals_gems_shop_rotations (
  rotation_start timestamptz primary key,
  offers jsonb not null check (jsonb_typeof(offers) = 'array' and jsonb_array_length(offers) = 20),
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists public.bf_medals_gems_shop_purchases (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  rotation_start timestamptz not null,
  slot smallint not null check (slot between 1 and 20),
  cosmetic_key text not null,
  cosmetic_kind text not null,
  currency text not null check (currency in ('medals', 'gems')),
  amount bigint not null check (amount > 0),
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id)
);

alter table public.bf_medals_gems_shop_rotations enable row level security;
alter table public.bf_medals_gems_shop_purchases enable row level security;
revoke all on public.bf_medals_gems_shop_rotations, public.bf_medals_gems_shop_purchases
  from public, anon, authenticated;

alter table public.bf_cosmetic_items
  add column if not exists source_shop_purchase uuid;

do $shop_source_check$
declare
  v_source_columns text;
begin
  select string_agg(format('%I', columns.name), ', ' order by columns.ordinality)
  into v_source_columns
  from unnest(array[
    'source_exploration',
    'source_adjustment',
    'source_inbox',
    'source_crate_opening',
    'source_daily_spinner',
    'source_blessed_opening_request',
    'source_peggle',
    'source_shop_purchase'
  ]) with ordinality as columns(name, ordinality)
  join pg_attribute attribute
    on attribute.attrelid = 'public.bf_cosmetic_items'::regclass
    and attribute.attname = columns.name
    and attribute.attnum > 0
    and not attribute.attisdropped;

  if v_source_columns is null
    or position('source_exploration' in v_source_columns) = 0
    or position('source_adjustment' in v_source_columns) = 0
    or position('source_inbox' in v_source_columns) = 0
    or position('source_crate_opening' in v_source_columns) = 0
    or position('source_daily_spinner' in v_source_columns) = 0
    or position('source_blessed_opening_request' in v_source_columns) = 0
    or position('source_shop_purchase' in v_source_columns) = 0 then
    raise exception 'The cosmetic item source fields do not match the supported schema.';
  end if;

  alter table public.bf_cosmetic_items
    drop constraint if exists bf_cosmetic_items_source_check;
  execute format(
    'alter table public.bf_cosmetic_items add constraint bf_cosmetic_items_source_check check (num_nonnulls(%s) = 1) not valid',
    v_source_columns
  );
  alter table public.bf_cosmetic_items
    validate constraint bf_cosmetic_items_source_check;
end
$shop_source_check$;

do $shop_purchase_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.bf_cosmetic_items'::regclass
      and conname = 'bf_cosmetic_items_source_shop_purchase_fkey'
  ) then
    alter table public.bf_cosmetic_items
      add constraint bf_cosmetic_items_source_shop_purchase_fkey
      foreign key (user_id, source_shop_purchase)
      references public.bf_medals_gems_shop_purchases(user_id, request_id)
      deferrable initially deferred;
  end if;
end
$shop_purchase_fk$;

create unique index if not exists bf_cosmetic_items_shop_purchase_once
  on public.bf_cosmetic_items(user_id, source_shop_purchase)
  where source_shop_purchase is not null;

create or replace function public.bf_medals_gems_shop_rotation_start(p_now timestamptz)
returns timestamptz
language sql
immutable
strict
set search_path = public, pg_temp
as $function$
  select to_timestamp(floor(extract(epoch from p_now) / 28800) * 28800);
$function$;
revoke all on function public.bf_medals_gems_shop_rotation_start(timestamptz) from public, anon, authenticated;

create or replace function public.bf_medals_gems_shop_is_animated(p_kind text, p_key text)
returns boolean
language sql
immutable
strict
set search_path = public, pg_temp
as $function$
  select case
    when p_kind = 'particle' then true
    when p_kind = 'name_color' then regexp_replace(p_key, '^name-', '') in (
      'animated-neon','animated-ocean','animated-forest','animated-flame','animated-rainbow',
      'animated-galaxy','animated-gold','animated-ice','animated-sunset','animated-candy'
    )
    when p_kind = 'border' then p_key = any(array[
      'aurora','nebula','starlight','comet','solar-flare','lava-flow','tide','rainfall','fireflies',
      'lightning','prism-spin','hologram','neon-pulse','heartbeat','clockwork','snowfall','windstream',
      'petal-drift','stardust','biolume','blazing-fire','rolling-waves','storm-clouds','crystal-shimmer',
      'electric-storm','meteor-shower','cosmic-drift','beating-hearts','molten-gold','silver-shine',
      'enchanted-vines','northern-lights','birthday-confetti-border','aurora-ribbons','copper-current',
      'starlit-circuit','plasma-arc','ocean-foam','drifting-pollen','ember-sparks','glacier-glint',
      'rainbow-sweep','sonar-pulse','honey-flow','marching-ants','tiger-prowl','bubble-stream',
      'meteor-belt','sandstorm','firefly-swarm','frost-creep','opal-fire','river-current',
      'cherry-blossom-wind','magma-veins','comet-tail-rain','lighthouse-beam','windmill-sails',
      'loom-shuttle','potters-wheel','stained-rose-window','murmuration','salmon-run',
      'monarch-migration','jellyfish-bloom','geyser-steam','tidepool-anemone','wolf-moon-howl',
      'dragonfly-shimmer','savanna-heat-haze','bamboo-rustle','hummingbird-iridesce','cicada-chorus',
      'raindrop-ripples','blacksmith-forge','glassblower-swirl','tumbleweed-roll','krill-swarm',
      'spider-silk-dew','puffin-cliff-surf','termite-mound-tunnels','rainforest-drizzle','cloud-parade',
      'rainbow-ink-bloom','meadow-wind','aurora-ribbon','falling-maple','rising-bubbles','pollinator-flight',
      'molten-stained-glass','tidal-moon','firefly-swirl','prismatic-ribbon','crystal-pulse','nebula-drip',
      'sunburst-rotator','coral-current','moonlit-moths','glacial-flow','painted-comet','ink-ripple',
      'starflower-waltz','golden-grass-sway','stormglass','jellyfish-drift','firepetal-flicker',
      'tidepool-spark','dandelion-drift','candy-kaleidoscope','opal-orbit','thundershade','feather-fan',
      'prism-rainfall','flamingo-parade','birch-wind','seafoam-lace','rose-gold-ember','cloudburst-lace',
      'night-garden','aurora-canopy','violet-swirl','spectrum-pulse','kelp-forest','orchid-dance',
      'meteor-stitch','honey-lanterns','monsoon-vines','cinder-moths','glittering-geode','inkblot-surge',
      'blooming-nebula'
    ])
    when p_kind = 'footer_color' then p_key = any(array[
      'footer-aurora','footer-prism','footer-ember','footer-nebula','footer-tidal','footer-candy',
      'footer-opal','footer-citrus','footer-cosmic','footer-frost-flow','footer-volcanic-flow',
      'footer-solar-drift','footer-deep-current','footer-prismatic-surge','footer-drifting-snow',
      'footer-rising-bubbles','footer-falling-leaves','footer-firefly-meadow','footer-starfield-drift',
      'footer-rain-streaks','footer-ember-rise','footer-scanline-glow','footer-marching-chevrons',
      'footer-rolling-dunes','footer-kelp-sway','footer-plaid-glide','footer-honey-drip',
      'footer-polka-parade','footer-rainbow-ribbon','footer-lava-lamp','footer-sakura-wind',
      'footer-meteor-trails','footer-ripple-pond','footer-quartz-glint','footer-carousel-lights',
      'footer-clocktower-gears','footer-weaver-shuttle','footer-kiln-glow','footer-lantern-festival',
      'footer-starling-swirl','footer-koi-pond','footer-penguin-march','footer-bat-cave',
      'footer-glowworm-grotto','footer-whale-song','footer-aspen-flicker','footer-dandelion-drift',
      'footer-tide-pool-shimmer','footer-aurora-curtain','footer-dust-devil','footer-tadpole-swim',
      'footer-cloud-shadow','footer-gemstone-facets','footer-heron-wade'
    ])
    else false
  end;
$function$;
revoke all on function public.bf_medals_gems_shop_is_animated(text, text) from public, anon, authenticated;

create or replace function public.bf_medals_gems_shop_ensure_rotation(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_start timestamptz := public.bf_medals_gems_shop_rotation_start(p_now);
  v_offers jsonb;
begin
  select offers into v_offers
  from public.bf_medals_gems_shop_rotations
  where rotation_start = v_start;

  if v_offers is null then
    perform pg_advisory_xact_lock(hashtextextended('bf:medals-gems-shop:' || v_start::text, 0));
    select offers into v_offers
    from public.bf_medals_gems_shop_rotations
    where rotation_start = v_start;
    if v_offers is null then
      with picked as (
        select c.kind, c.key, c.name, c.symbol, random() as shuffle
        from public.bf_cosmetic_catalog c
        where not coalesce(c.exclusive, false)
          and c.key not in ('outline-black', 'outline-white')
        order by shuffle, c.key
        limit 20
      ), numbered as (
        select row_number() over (order by shuffle, key)::integer as slot,
          kind, key, name, symbol,
          public.bf_medals_gems_shop_is_animated(kind, key) as animated
        from picked
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'slot', slot,
        'kind', kind,
        'key', key,
        'name', name,
        'symbol', symbol,
        'animated', animated,
        'medals_price', case when animated then 2000 else 500 end,
        'gems_price', case when animated then 500 else 100 end
      ) order by slot), '[]'::jsonb)
      into v_offers
      from numbered;

      if jsonb_array_length(v_offers) <> 20 then
        raise exception using errcode = 'P0001',
          message = 'The rotating cosmetic shop does not have enough eligible items yet.';
      end if;

      insert into public.bf_medals_gems_shop_rotations(rotation_start, offers)
      values (v_start, v_offers)
      on conflict (rotation_start) do nothing;
      select offers into v_offers
      from public.bf_medals_gems_shop_rotations
      where rotation_start = v_start;
    end if;
  end if;
  return v_offers;
end
$function$;
revoke all on function public.bf_medals_gems_shop_ensure_rotation(timestamptz) from public, anon, authenticated;

create or replace function public.bf_medals_gems_shop_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_start timestamptz;
  v_offers jsonb;
begin
  if v_user is null then
    raise exception using errcode = 'P0001', message = 'Sign in to open the Medals / Gems Shop.';
  end if;
  v_start := public.bf_medals_gems_shop_rotation_start(v_now);
  v_offers := public.bf_medals_gems_shop_ensure_rotation(v_now);
  return jsonb_build_object(
    'rotation_start', v_start,
    'next_at', v_start + interval '8 hours',
    'server_now', v_now,
    'offers', v_offers,
    'medals_balance', coalesce((
      select balance from public.bf_care_decathlon_medals where user_id = v_user
    ), 0),
    'gems_balance', coalesce((
      select balance from public.bf_trophy_wars_gems where user_id = v_user
    ), 0)
  );
end
$function$;
revoke all on function public.bf_medals_gems_shop_state() from public, anon;
grant execute on function public.bf_medals_gems_shop_state() to authenticated;

create or replace function public.bf_medals_gems_shop_buy(
  p_request_id uuid,
  p_rotation_start timestamptz,
  p_slot integer,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user uuid := auth.uid();
  v_prior public.bf_medals_gems_shop_purchases;
  v_now timestamptz := clock_timestamp();
  v_start timestamptz;
  v_offers jsonb;
  v_offer jsonb;
  v_cost bigint;
  v_balance bigint;
  v_medals bigint;
  v_gems bigint;
  v_item uuid;
  v_result jsonb;
begin
  if v_user is null then
    raise exception using errcode = 'P0001', message = 'Sign in to buy a cosmetic.';
  end if;
  if p_request_id is null or p_rotation_start is null
    or p_slot is null or p_slot not between 1 and 20
    or p_currency is null or p_currency not in ('medals', 'gems') then
    raise exception using errcode = 'P0001', message = 'Choose a valid cosmetic and payment currency.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('bf:medals-gems-shop-purchase:' || v_user::text, 0));
  select * into v_prior
  from public.bf_medals_gems_shop_purchases
  where user_id = v_user and request_id = p_request_id;
  if v_prior.request_id is not null then
    if v_prior.rotation_start is distinct from p_rotation_start
      or v_prior.slot is distinct from p_slot
      or v_prior.currency is distinct from p_currency then
      raise exception using errcode = 'P0001',
        message = 'This purchase request was already used for a different offer or currency.';
    end if;
    return v_prior.result || jsonb_build_object('already_applied', true);
  end if;

  v_start := public.bf_medals_gems_shop_rotation_start(v_now);
  if p_rotation_start is distinct from v_start then
    raise exception using errcode = 'P0001',
      message = 'These offers have rotated. Refresh the Shop and choose again.';
  end if;
  v_offers := public.bf_medals_gems_shop_ensure_rotation(v_now);
  v_offer := v_offers -> (p_slot - 1);
  if v_offer is null or (v_offer ->> 'slot')::integer <> p_slot then
    raise exception using errcode = 'P0001', message = 'This cosmetic offer is no longer available.';
  end if;
  v_cost := case p_currency
    when 'medals' then (v_offer ->> 'medals_price')::bigint
    else (v_offer ->> 'gems_price')::bigint
  end;

  -- Match the account-wide serialization used by other currency purchases.
  perform 1 from public.profiles where id = v_user for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Player account not found.';
  end if;
  if p_currency = 'medals' then
    insert into public.bf_care_decathlon_medals(user_id, balance)
    values (v_user, 0) on conflict (user_id) do nothing;
    update public.bf_care_decathlon_medals
    set balance = balance - v_cost, updated_at = clock_timestamp()
    where user_id = v_user and balance >= v_cost
    returning balance into v_balance;
  else
    insert into public.bf_trophy_wars_gems(user_id, balance)
    values (v_user, 0) on conflict (user_id) do nothing;
    update public.bf_trophy_wars_gems
    set balance = balance - v_cost, updated_at = clock_timestamp()
    where user_id = v_user and balance >= v_cost
    returning balance into v_balance;
  end if;
  if not found then
    raise exception using errcode = 'P0001',
      message = format('You need %s %s for this cosmetic.', v_cost, p_currency);
  end if;

  insert into public.bf_medals_gems_shop_purchases(
    user_id, request_id, rotation_start, slot, cosmetic_key, cosmetic_kind, currency, amount
  ) values (
    v_user, p_request_id, v_start, p_slot, v_offer ->> 'key', v_offer ->> 'kind', p_currency, v_cost
  );

  insert into public.bf_cosmetic_items(user_id, key, kind, source_shop_purchase)
  values (v_user, v_offer ->> 'key', v_offer ->> 'kind', p_request_id)
  returning id into v_item;

  select coalesce(balance, 0) into v_medals
  from public.bf_care_decathlon_medals where user_id = v_user;
  select coalesce(balance, 0) into v_gems
  from public.bf_trophy_wars_gems where user_id = v_user;

  v_result := jsonb_build_object(
    'request_id', p_request_id,
    'rotation_start', v_start,
    'slot', p_slot,
    'offer', v_offer,
    'currency', p_currency,
    'amount', v_cost,
    'item_id', v_item,
    'medals_balance', v_medals,
    'gems_balance', v_gems,
    'already_applied', false
  );
  update public.bf_medals_gems_shop_purchases
  set result = v_result
  where user_id = v_user and request_id = p_request_id;
  return v_result;
end
$function$;
revoke all on function public.bf_medals_gems_shop_buy(uuid, timestamptz, integer, text) from public, anon;
grant execute on function public.bf_medals_gems_shop_buy(uuid, timestamptz, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
