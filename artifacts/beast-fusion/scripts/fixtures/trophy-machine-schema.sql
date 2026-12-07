-- Minimal isolated database fixture, never a live Supabase migration.
do $$ begin
  if current_database()<>'bf_trophy_test' then raise exception 'Use the disposable bf_trophy_test database'; end if;
end $$;
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create table public.profiles(id uuid primary key references auth.users);
create table public.bf_wallets(
  user_id uuid primary key references auth.users, balance bigint not null default 0,
  updated_at timestamptz default clock_timestamp()
);
create table public.bf_coin_events(
  user_id uuid, event_key text,kind text,amount bigint,details jsonb,
  unique(user_id,event_key)
);
create table public.bf_economy_rules(hourly integer not null,daily integer not null);
insert into public.bf_economy_rules values(25,75);
create table public.bf_trophy_catalog(
  id uuid primary key default gen_random_uuid(),name text,image_path text,active boolean default true,
  created_at timestamptz default clock_timestamp()
);
create table public.bf_player_trophies(
  user_id uuid references public.profiles,trophy_id uuid references public.bf_trophy_catalog,
  quantity integer not null check(quantity>0),acquired_at timestamptz default clock_timestamp(),
  primary key(user_id,trophy_id)
);
create table public.bf_trophy_favorites(
  user_id uuid,trophy_id uuid,slot smallint,primary key(user_id,slot),unique(user_id,trophy_id)
);
create table public.bf_trophy_purchases(
  user_id uuid,request_id uuid,trophy_id uuid,result jsonb,
  primary key(user_id,request_id)
);
create table public.cards(id uuid,owner_id uuid,copies integer,source_catalog_id uuid,discovery_identity text);
create table public.bf_card_variants(id uuid);
create table public.bf_ranked_custom_requests(id uuid,status text,user_id uuid,source text,month date,period_kind text);
create table public.bf_trade_listings(id uuid primary key,buyer_id uuid);
create table public.bf_trade_offers(id uuid primary key,buyer_id uuid,seller_id uuid);
create table public.bf_trade_escrow(
  id bigint generated always as identity primary key, listing_id uuid,offer_id uuid,owner_id uuid,
  asset_type text,asset_id text,quantity integer check(quantity>0),
  snapshot jsonb not null default '{}',previous_status text
);
