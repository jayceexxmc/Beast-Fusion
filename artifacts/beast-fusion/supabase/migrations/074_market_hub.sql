begin;

create table if not exists public.bf_market_featured (
  period_start timestamptz not null,
  rarity text not null check (rarity in ('common','uncommon','rare','epic','legendary','mythical')),
  catalog_id uuid references public.bf_animal_catalog(id) on delete set null,
  primary key (period_start, rarity)
);

create table if not exists public.bf_market_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start timestamptz not null,
  rarity text not null check (rarity in ('common','uncommon','rare','epic','legendary','mythical')),
  catalog_id uuid not null,
  card_id uuid,
  request_id uuid not null,
  amount integer not null check (amount > 0),
  card_snapshot jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, period_start, rarity),
  unique (user_id, request_id)
);

alter table public.bf_market_featured enable row level security;
alter table public.bf_market_purchases enable row level security;
revoke all on public.bf_market_featured, public.bf_market_purchases from public, anon, authenticated;

alter table public.bf_coin_events drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
 check(kind in ('match','level','hourly','daily','crate','minigame','care','admin','paid_store','bible','market'));

create or replace function public.bf_market_seed_period(p_period timestamptz)
returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (select count(*)=6
      from public.bf_market_featured
      where period_start=p_period) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'bf-market-hour:' || to_char(p_period at time zone 'UTC','YYYY-MM-DD"T"HH24'), 0
  ));

  insert into public.bf_market_featured(period_start,rarity,catalog_id)
  select p_period,t.rarity,(
    select a.id
    from public.bf_crate_animal_pool a
    where a.rarity=t.rarity
    order by random()
    limit 1
  )
  from (values
    ('common'::text),('uncommon'::text),('rare'::text),
    ('epic'::text),('legendary'::text),('mythical'::text)
  ) as t(rarity)
  on conflict (period_start,rarity) do nothing;
end
$$;

create or replace function public.bf_market_state()
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  t timestamptz := clock_timestamp();
  period timestamptz;
  slots jsonb;
begin
  if uid is null then raise exception 'Sign in to visit the Market Hub'; end if;
  period := date_trunc('hour',t);
  perform public.bf_market_seed_period(period);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'rarity',tier.rarity,
      'price',tier.price,
      'card',case when featured.catalog_id is null or animal.id is null then null else
        jsonb_build_object(
          'id',animal.id,
          'name',coalesce(nullif(shared.name,''),animal.name),
          'element',animal.element,
          'power',animal.power,
          'rarity',animal.rarity,
          'species',animal.species,
          'art_seed',animal.art_seed,
          'shared_image_path',shared.image_path
        ) end,
      'purchased',purchase.id is not null
    ) order by tier.position
  ),'[]'::jsonb)
  into slots
  from (values
    (1,'common'::text,25),
    (2,'uncommon'::text,50),
    (3,'rare'::text,200),
    (4,'epic'::text,500),
    (5,'legendary'::text,800),
    (6,'mythical'::text,2000)
  ) as tier(position,rarity,price)
  left join public.bf_market_featured featured
    on featured.period_start=period and featured.rarity=tier.rarity
  left join public.bf_animal_catalog animal on animal.id=featured.catalog_id
  left join public.bf_shared_defaults shared on shared.identity='animal:'||animal.id::text
  left join public.bf_market_purchases purchase
    on purchase.user_id=uid and purchase.period_start=period and purchase.rarity=tier.rarity;

  return jsonb_build_object(
    'server_time',t,
    'period_start',period,
    'next_restock_at',period+interval '1 hour',
    'slots',slots
  );
end
$$;

create or replace function public.bf_market_purchase(p_request uuid,p_rarity text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  t timestamptz := clock_timestamp();
  period timestamptz;
  price integer;
  featured public.bf_market_featured;
  template public.bf_animal_catalog;
  owned public.cards;
  purchase public.bf_market_purchases;
  request_card jsonb;
  rarity_name text;
  shared_path text;
  event_key text;
begin
  if uid is null then raise exception 'Sign in to purchase a Market Hub card'; end if;
  if p_request is null then raise exception 'A unique purchase request is required'; end if;
  if p_rarity is null or p_rarity not in ('common','uncommon','rare','epic','legendary','mythical') then
    raise exception 'Unknown Market Hub rarity';
  end if;

  select * into purchase
  from public.bf_market_purchases
  where user_id=uid and request_id=p_request;
  if found then
    return jsonb_build_object(
      'market',public.bf_market_state(),
      'purchase',jsonb_build_object('rarity',purchase.rarity,'price',purchase.amount,'card',purchase.card_snapshot),
      'already_applied',true
    );
  end if;

  period:=date_trunc('hour',t);
  perform public.bf_market_seed_period(period);
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;

  if exists (
    select 1 from public.bf_market_purchases
    where user_id=uid and period_start=period and rarity=p_rarity
  ) then raise exception 'You already bought this rarity this hour. It restocks at the next hour'; end if;

  select * into featured from public.bf_market_featured
  where period_start=period and rarity=p_rarity for update;
  if featured.catalog_id is null then
    raise exception 'No eligible animal is currently in stock for this rarity';
  end if;
  select * into template from public.bf_animal_catalog where id=featured.catalog_id;
  if template.id is null or not exists (
    select 1 from public.bf_crate_animal_pool where id=featured.catalog_id
  ) then raise exception 'This featured card is no longer eligible; refresh the Market Hub'; end if;

  price:=case p_rarity
    when 'common' then 25
    when 'uncommon' then 50
    when 'rare' then 200
    when 'epic' then 500
    when 'legendary' then 800
    when 'mythical' then 2000
  end;
  if (select balance from public.bf_wallets where user_id=uid)<price then
    raise exception 'Not enough coins for this Market Hub card';
  end if;

  select * into owned
  from public.cards
  where owner_id=uid and source_catalog_id=template.id
  for update;
  if owned.id is not null then
    if owned.copies>=99 then raise exception 'This card is at its 99-copy limit'; end if;
    update public.cards set copies=copies+1 where id=owned.id returning * into owned;
  else
    insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
    values(uid,template.name,template.element,template.power,'Animal',template.rarity,template.id,template.species,template.art_seed,
      'A featured animal purchased in the Market Hub. Rarity is cosmetic; Power never scales with rarity or level.')
    returning * into owned;
  end if;

  select coalesce(nullif(shared.name,''),template.name),shared.image_path
  into rarity_name,shared_path
  from (select 1) singleton
  left join public.bf_shared_defaults shared on shared.identity='animal:'||template.id::text;

  request_card:=jsonb_build_object(
    'id',template.id,
    'name',coalesce(rarity_name,template.name),
    'element',template.element,
    'power',template.power,
    'rarity',template.rarity,
    'species',template.species,
    'art_seed',template.art_seed,
    'shared_image_path',shared_path
  );
  event_key:='market:'||to_char(period at time zone 'UTC','YYYYMMDDHH24')||':'||p_rarity;

  insert into public.bf_market_purchases(user_id,period_start,rarity,catalog_id,card_id,request_id,amount,card_snapshot)
  values(uid,period,p_rarity,template.id,owned.id,p_request,price,request_card)
  returning * into purchase;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,event_key,'market',-price,jsonb_build_object(
    'rarity',p_rarity,'card_id',template.id,'card_name',request_card->>'name','period_start',period
  ));
  update public.bf_wallets set balance=balance-price,updated_at=t where user_id=uid;
  request_card:=jsonb_build_object('rarity',p_rarity,'price',price,'card',purchase.card_snapshot);

  return jsonb_build_object(
    'market',public.bf_market_state(),
    'purchase',request_card,
    'already_applied',false
  );
end
$$;

revoke all on function public.bf_market_seed_period(timestamptz),
  public.bf_market_state(),public.bf_market_purchase(uuid,text)
  from public,anon,authenticated;
grant execute on function public.bf_market_state(),public.bf_market_purchase(uuid,text) to authenticated;

commit;
