begin;

-- Regular crates are now saved unopened. The special Ranked inventories stay
-- in bf_ranked_inventory so existing Ranked opening/reward behavior is intact.
create table public.bf_crate_inventory(
  user_id uuid not null references auth.users(id) on delete cascade,
  crate_key text not null references public.bf_crate_types(key) on delete restrict,
  quantity integer not null default 0 check(quantity between 0 and 1000000),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,crate_key)
);
create table public.bf_crate_inventory_purchases(
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  crate_key text not null references public.bf_crate_types(key) on delete restrict,
  quantity integer not null check(quantity between 1 and 10),
  cost integer not null check(cost>0),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
create table public.bf_crate_inventory_opens(
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  crate_key text not null references public.bf_crate_types(key) on delete restrict,
  quantity integer not null check(quantity between 1 and 10),
  openings jsonb not null check(jsonb_typeof(openings)='array'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);

create table public.bf_trade_listings(
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(length(trim(title)) between 1 and 80),
  description text not null default '' check(length(description)<=500),
  status text not null default 'active' check(status in('active','completed','withdrawn')),
  assets jsonb not null default '{}',
  buyer_id uuid references auth.users(id) on delete set null,
  accepted_offer_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index bf_trade_listings_active on public.bf_trade_listings(created_at desc) where status='active';

create table public.bf_trade_offers(
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.bf_trade_listings(id) on delete restrict,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  status text not null check(status in('pending_seller','pending_buyer','accepted','declined','countered','withdrawn','cancelled')),
  buyer_assets jsonb not null default '{}',
  seller_assets jsonb not null default '{}',
  counter_count integer not null default 0 check(counter_count between 0 and 20),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz
);
create index bf_trade_offers_listing on public.bf_trade_offers(listing_id,created_at desc);
create index bf_trade_offers_buyer on public.bf_trade_offers(buyer_id,created_at desc);
create index bf_trade_offers_seller on public.bf_trade_offers(seller_id,created_at desc);
create unique index bf_trade_one_active_thread on public.bf_trade_offers(listing_id,buyer_id)
 where status in('pending_seller','pending_buyer');

create table public.bf_trade_escrow(
  id bigint generated always as identity primary key,
  listing_id uuid references public.bf_trade_listings(id) on delete restrict,
  offer_id uuid references public.bf_trade_offers(id) on delete restrict,
  owner_id uuid not null references auth.users(id) on delete cascade,
  asset_type text not null check(asset_type in('card','coins','fusion_cell','variant','variant_token','crate','voucher')),
  asset_id text not null,
  quantity integer not null check(quantity>0),
  snapshot jsonb not null default '{}',
  previous_status text,
  created_at timestamptz not null default clock_timestamp(),
  check((listing_id is null) <> (offer_id is null)),
  unique(listing_id,offer_id,owner_id,asset_type,asset_id)
);
create index bf_trade_escrow_owner on public.bf_trade_escrow(owner_id);

create table public.bf_trade_revisions(
  id bigint generated always as identity primary key,
  offer_id uuid not null references public.bf_trade_offers(id) on delete restrict,
  turn integer not null check(turn between 1 and 21),
  actor_id uuid not null references auth.users(id) on delete cascade,
  buyer_assets jsonb not null,
  seller_assets jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(offer_id,turn)
);

create table public.bf_trade_actions(
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  action text not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);

alter table public.bf_coin_events drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
  check(kind in('match','level','hourly','daily','crate','minigame','care','admin','paid_store','bible','market','trade'));

alter table public.bf_ranked_custom_requests drop constraint bf_ranked_custom_requests_status_check;
alter table public.bf_ranked_custom_requests add constraint bf_ranked_custom_requests_status_check
  check(status in('available','pending','approved','rejected','in_market'));

alter table public.bf_crate_inventory enable row level security;
alter table public.bf_crate_inventory_purchases enable row level security;
alter table public.bf_crate_inventory_opens enable row level security;
alter table public.bf_trade_listings enable row level security;
alter table public.bf_trade_offers enable row level security;
alter table public.bf_trade_escrow enable row level security;
alter table public.bf_trade_revisions enable row level security;
alter table public.bf_trade_actions enable row level security;
revoke all on public.bf_crate_inventory,public.bf_crate_inventory_purchases,public.bf_crate_inventory_opens,
  public.bf_trade_listings,public.bf_trade_offers,public.bf_trade_escrow,public.bf_trade_revisions,public.bf_trade_actions
  from public,anon,authenticated;

create or replace function public.bf_economy_action_base(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid;w public.bf_wallets;r public.bf_economy_rules;
 t timestamptz;today date;v_kind text;amount integer;event public.bf_coin_events;
 cfg jsonb;opening public.bf_crate_openings;cards jsonb:='[]';inventory_open boolean:=false;
begin
 if uid is null then raise exception 'Sign in to earn or spend coins';end if;
 if p_action not in('claim_hourly','claim_daily','buy_crate') then raise exception 'Unknown economy action';end if;
 req:=nullif(p_payload->>'request_id','')::uuid;
 if req is null then raise exception 'A unique request ID is required';end if;
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 select * into w from public.bf_wallets where user_id=uid for update;
 select * into r from public.bf_economy_rules;
 t:=clock_timestamp();today:=(t at time zone 'UTC')::date;
 if p_action='buy_crate' then
  cfg:=public.bf_crate_config(p_payload->>'crate');
  r.crate_cost:=(cfg->>'cost')::integer;r.crate_cards:=(cfg->>'card_count')::integer;
  inventory_open:=coalesce(current_setting('bf.inventory_crate_open',true),'')=uid::text;
  select * into opening from public.bf_crate_openings where user_id=uid and request_id=req;
  if opening.id is not null then
   if opening.crate_key<>p_payload->>'crate' then raise exception 'This crate receipt has a different crate';end if;
   return jsonb_build_object('state',public.bf_economy_state(),'opening',to_jsonb(opening),
    'change',jsonb_build_object('kind','crate','amount',-opening.cost,'already_applied',true));
  end if;
  if not inventory_open and w.balance<r.crate_cost then raise exception 'Not enough coins to buy this crate';end if;
  cards:=public.bf_grant_crate_cards(uid,p_payload->>'crate');
  insert into public.bf_crate_openings(user_id,request_id,cost,cards,crate_key)
   values(uid,req,case when inventory_open then 0 else r.crate_cost end,cards,p_payload->>'crate') returning * into opening;
  if not inventory_open then
   insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'crate:'||req,'crate',-r.crate_cost,jsonb_build_object('opening_id',opening.id,'animals',r.crate_cards));
   update public.bf_wallets set balance=balance-r.crate_cost,updated_at=t where user_id=uid;
   amount:=-r.crate_cost;
  else amount:=0;end if;
  v_kind:='crate';
 else
  v_kind:=replace(p_action,'claim_','');
  select * into event from public.bf_coin_events where user_id=uid and event_key=v_kind||':'||req;
  if event.id is not null then
   return jsonb_build_object('state',public.bf_economy_state(),'opening',null,
    'change',jsonb_build_object('kind',v_kind,'amount',event.amount,'already_applied',true));
  end if;
  if v_kind='hourly' then
   if w.hourly_claimed_at is not null and w.hourly_claimed_at+interval '1 hour'>t then raise exception 'Hourly reward is not ready yet';end if;
   amount:=r.hourly;update public.bf_wallets set hourly_claimed_at=t where user_id=uid;
  else
   if w.daily_claimed_on>=today then raise exception 'Daily reward has already been claimed; resets at 00:00 UTC';end if;
   amount:=r.daily;update public.bf_wallets set daily_claimed_on=today where user_id=uid;
  end if;
  perform public.bf_credit_coins(uid,v_kind||':'||req,v_kind,amount,jsonb_build_object('claimed_at',t));
 end if;
 return jsonb_build_object('state',public.bf_economy_state(),
  'opening',case when opening.id is null then null else to_jsonb(opening) end,
  'change',jsonb_build_object('kind',v_kind,'amount',amount,'already_applied',false));
end$$;

alter function public.bf_economy_state() rename to bf_economy_state_before_trading;
create function public.bf_economy_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 result:=public.bf_economy_state_before_trading();
 return result||jsonb_build_object('crate_inventory',
  coalesce((select jsonb_object_agg(crate_key,quantity) from public.bf_crate_inventory
    where user_id=auth.uid() and quantity>0),'{}'::jsonb));
end$$;
revoke all on function public.bf_economy_state_before_trading() from public,anon,authenticated;
revoke all on function public.bf_economy_state() from public,anon,authenticated;
grant execute on function public.bf_economy_state() to authenticated;

create function public.bf_purchase_crate_inventory(p_request uuid,p_quantity integer,p_crate text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();cfg jsonb;cost integer;w public.bf_wallets;old public.bf_crate_inventory_purchases;
 old_batch public.bf_crate_batches;stock integer;
begin
 if uid is null then raise exception 'Sign in to buy crates';end if;
 if p_request is null or p_quantity not between 1 and 10 then raise exception 'Choose 1 to 10 crates';end if;
 if p_crate in('mythic_plus','unique') then raise exception 'This crate is not sold in the earned-coin shop';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
 select * into w from public.bf_wallets where user_id=uid for update;
 select * into old from public.bf_crate_inventory_purchases where user_id=uid and request_id=p_request;
 if found then
  if old.quantity<>p_quantity or old.crate_key<>p_crate then raise exception 'This purchase receipt has different details';end if;
  return jsonb_build_object('state',public.bf_economy_state(),'change',jsonb_build_object('kind','crate_inventory','amount',-old.cost,'already_applied',true));
 end if;
 -- A request made by the older immediate-open shop may still be pending in sessionStorage.
 -- Its old receipt must be replayed, never charged again or converted into another crate.
 select * into old_batch from public.bf_crate_batches where user_id=uid and request_id=p_request;
 if found then
  if old_batch.quantity<>p_quantity or old_batch.crate_key<>p_crate then raise exception 'This purchase receipt has different details';end if;
  return jsonb_build_object('state',public.bf_economy_state(),'change',jsonb_build_object('kind','crate','amount',-old_batch.cost,'already_applied',true));
 end if;
 cfg:=public.bf_crate_config(p_crate);
 if not coalesce((cfg->>'available')::boolean,false) then raise exception '%',cfg->>'unavailable_reason';end if;
 cost:=(cfg->>'cost')::integer*p_quantity;
 if w.balance<cost then raise exception 'Not enough coins to buy these crates';end if;
 insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(uid,p_crate,p_quantity)
  on conflict(user_id,crate_key) do update set quantity=bf_crate_inventory.quantity+excluded.quantity,updated_at=clock_timestamp()
  returning quantity into stock;
 if stock>1000000 then raise exception 'Crate inventory limit reached';end if;
 insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,'crate-inventory:'||p_request,'crate',-cost,jsonb_build_object('crate_key',p_crate,'quantity',p_quantity,'stored_unopened',true));
 update public.bf_wallets set balance=balance-cost,updated_at=clock_timestamp() where user_id=uid;
 insert into public.bf_crate_inventory_purchases(user_id,request_id,crate_key,quantity,cost)
  values(uid,p_request,p_crate,p_quantity,cost);
 return jsonb_build_object('state',public.bf_economy_state(),
  'change',jsonb_build_object('kind','crate_inventory','amount',-cost,'already_applied',false));
end$$;

create function public.bf_open_crate_inventory(p_request uuid,p_quantity integer,p_crate text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();old public.bf_crate_inventory_opens;stock integer;cfg jsonb;
 i integer;child uuid;res jsonb;openings jsonb:='[]';previous_setting text;
begin
 if uid is null then raise exception 'Sign in to open crates';end if;
 if p_request is null or p_quantity not between 1 and 10 then raise exception 'Choose 1 to 10 crates';end if;
 if p_crate in('mythic_plus','unique') then raise exception 'Open special Ranked crates on the Ranked page';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
 select * into old from public.bf_crate_inventory_opens where user_id=uid and request_id=p_request;
 if found then
  if old.quantity<>p_quantity or old.crate_key<>p_crate then raise exception 'This open request has different details';end if;
  return jsonb_build_object('state',public.bf_economy_state(),'opening',old.openings->(p_quantity-1),
   'openings',old.openings,'change',jsonb_build_object('kind','crate_open','amount',0,'already_applied',true));
 end if;
 cfg:=public.bf_crate_config(p_crate);
 if not coalesce((cfg->>'available')::boolean,false) then raise exception '%',cfg->>'unavailable_reason';end if;
 select quantity into stock from public.bf_crate_inventory where user_id=uid and crate_key=p_crate for update;
 if coalesce(stock,0)<p_quantity then raise exception 'Not enough unopened crates of this type';end if;
 update public.bf_crate_inventory set quantity=quantity-p_quantity,updated_at=clock_timestamp()
  where user_id=uid and crate_key=p_crate;
 previous_setting:=coalesce(current_setting('bf.inventory_crate_open',true),'');
 perform set_config('bf.inventory_crate_open',uid::text,true);
 for i in 1..p_quantity loop
  child:=md5('beast-fusion-open-inventory:'||uid||':'||p_request||':'||i)::uuid;
  res:=public.bf_economy_action('buy_crate',jsonb_build_object('request_id',child,'crate',p_crate));
  if res->'opening' is null or res->'opening'='null'::jsonb then raise exception 'Crate opening did not produce a receipt';end if;
  openings:=openings||jsonb_build_array(res->'opening');
 end loop;
 perform set_config('bf.inventory_crate_open',previous_setting,true);
 insert into public.bf_crate_inventory_opens(user_id,request_id,crate_key,quantity,openings)
  values(uid,p_request,p_crate,p_quantity,openings);
 return jsonb_build_object('state',public.bf_economy_state(),'opening',openings->(p_quantity-1),'openings',openings,
  'change',jsonb_build_object('kind','crate_open','amount',0,'already_applied',false));
end$$;

create function public.bf_trade_lock_pair(p_a uuid,p_b uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_a is null or p_b is null then raise exception 'Trade participant not found';end if;
 if p_a=p_b then perform pg_advisory_xact_lock(hashtextextended('trade-owner:'||p_a,0));
 elsif p_a::text<p_b::text then
  perform pg_advisory_xact_lock(hashtextextended('trade-owner:'||p_a,0));
  perform pg_advisory_xact_lock(hashtextextended('trade-owner:'||p_b,0));
 else
  perform pg_advisory_xact_lock(hashtextextended('trade-owner:'||p_b,0));
  perform pg_advisory_xact_lock(hashtextextended('trade-owner:'||p_a,0));
 end if;
end$$;

create function public.bf_trade_hold_bundle(p_owner uuid,p_bundle jsonb,p_listing uuid default null,p_offer uuid default null,p_allow_empty boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare b jsonb:=coalesce(p_bundle,'{}'::jsonb);uid uuid:=auth.uid();n integer;q integer;v_id uuid;v_key text;text_item text;
 c public.cards;v public.bf_card_variants;voucher public.bf_ranked_custom_requests;
 coins integer;cells integer;tokens integer;cards_out jsonb:='[]';variants_out jsonb:='[]';crates_out jsonb:='[]';vouchers_out jsonb:='[]';
 item jsonb;equipped uuid;prior text;available integer;
begin
 if uid is null or p_owner<>uid then raise exception 'Trade assets can only be escrowed from your own account';end if;
 if (p_listing is null)=(p_offer is null) then raise exception 'Invalid trade escrow context';end if;
 if jsonb_typeof(b)<>'object' or b-ARRAY['cards','coins','cells','variants','variant_tokens','crates','vouchers']<>'{}'::jsonb then
  raise exception 'Invalid trade bundle';
 end if;
 if coalesce(b->>'coins','0')!~'^[0-9]{1,7}$' or coalesce(b->>'cells','0')!~'^[0-9]{1,6}$'
   or coalesce(b->>'variant_tokens','0')!~'^[0-9]{1,6}$' then raise exception 'Trade quantities must be whole nonnegative numbers';end if;
 coins:=coalesce((b->>'coins')::integer,0);cells:=coalesce((b->>'cells')::integer,0);tokens:=coalesce((b->>'variant_tokens')::integer,0);
 if coins>1000000 or cells>100000 or tokens>100000 then raise exception 'Trade amount exceeds the allowed limit';end if;
 foreach v_key in array array['cards','variants','crates','vouchers'] loop
  if jsonb_typeof(coalesce(b->v_key,'[]'::jsonb))<>'array' then raise exception 'Trade item lists must be arrays';end if;
  if jsonb_array_length(coalesce(b->v_key,'[]'::jsonb))>30 then raise exception 'A bundle may contain at most 30 items of each type';end if;
 end loop;
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(coalesce(b->'cards','[]'::jsonb))) then raise exception 'List a card only once per bundle';end if;
 if (select count(*)<>count(distinct value) from jsonb_array_elements_text(coalesce(b->'variants','[]'::jsonb))) then raise exception 'List a variant only once per bundle';end if;
 if (select count(*)<>count(distinct value->>'key') from jsonb_array_elements(coalesce(b->'crates','[]'::jsonb))) then raise exception 'Combine each crate type into one line';end if;
 if (select count(*)<>count(distinct value) from jsonb_array_elements_text(coalesce(b->'vouchers','[]'::jsonb))) then raise exception 'List a voucher only once per bundle';end if;
 if coins>0 then
  update public.bf_wallets set balance=balance-coins,updated_at=clock_timestamp()
   where user_id=uid and balance>=coins;
  if not found then raise exception 'Not enough coins to escrow this offer';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'coins','coins',coins);
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
   values(uid,'trade:escrow:'||coalesce(p_listing,p_offer)::text||':'||uid||':'||gen_random_uuid(),'trade',-coins,
    jsonb_build_object('listing_id',p_listing,'offer_id',p_offer,'action','escrow'));
 end if;
 if cells>0 then
  update public.bf_care_wallets set fusion_cells=fusion_cells-cells where user_id=uid and fusion_cells>=cells;
  if not found then raise exception 'Not enough Fusion Cells to escrow this offer';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'fusion_cell','cells',cells);
 end if;
 if tokens>0 then
  update public.bf_ranked_inventory set variant_tokens=variant_tokens-tokens where user_id=uid and variant_tokens>=tokens;
  if not found then raise exception 'Not enough Variant Tokens to escrow this offer';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'variant_token','tokens',tokens);
 end if;
 for item in select value from jsonb_array_elements(coalesce(b->'cards','[]'::jsonb)) loop
  if coalesce(item->>'quantity','')!~'^[0-9]{1,2}$' then raise exception 'Card quantities must be between 1 and 99';end if;
  q:=(item->>'quantity')::integer;v_id:=(item->>'id')::uuid;
  if q not between 1 and 99 then raise exception 'Card quantities must be between 1 and 99';end if;
  select * into c from public.cards where id=v_id and owner_id=uid for update;
  if c.id is null then raise exception 'You no longer own a card in this bundle';end if;
  if c.copies<=q then raise exception 'Keep at least one copy of every card in your collection';end if;
  if exists(select 1 from public.bf_companions where card_id=c.id)
    or exists(select 1 from public.bf_care_active where card_id=c.id)
    or exists(select 1 from public.bf_care_breeding where card_id=c.id) then
   raise exception 'Care Den cards cannot be traded';end if;
  update public.cards set copies=copies-q where id=c.id;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'card',c.id::text,q,to_jsonb(c));
  cards_out:=cards_out||jsonb_build_array(jsonb_build_object('id',c.id,'identity',
   case when c.source_catalog_id is not null then 'animal:'||c.source_catalog_id::text else c.discovery_identity end,
   'name',coalesce(nullif(c.shared_name,''),c.name),'category',c.category,'rarity',c.rarity,
   'element',c.element,'power',c.power,'quantity',q));
 end loop;
 for text_item in select value from jsonb_array_elements_text(coalesce(b->'variants','[]'::jsonb)) loop
  v_id:=text_item::uuid;
  select cv.* into v from public.bf_card_variants cv join public.bf_variant_ownership own on own.variant_id=cv.id
   where cv.id=v_id and own.user_id=uid for update of cv;
  if v.id is null then raise exception 'You no longer own a variant in this bundle';end if;
  select card_id into equipped from public.bf_variant_equips where user_id=uid and variant_id=v_id for update;
  delete from public.bf_variant_equips where user_id=uid and variant_id=v_id;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,snapshot)
   values(p_listing,p_offer,uid,'variant',v_id::text,1,jsonb_build_object('equipped_card_id',equipped));
  variants_out:=variants_out||jsonb_build_array(jsonb_build_object('id',v.id,'label',v.label,
   'parent_identity',v.parent_identity,'parent_name',public.bf_variant_parent(v.parent_identity),
   'image_path',v.image_path,'ranked_prize',v.ranked_prize,'raid_event_id',v.raid_event_id));
 end loop;
 for item in select value from jsonb_array_elements(coalesce(b->'crates','[]'::jsonb)) loop
  v_key:=coalesce(item->>'key','');
  if coalesce(item->>'quantity','')!~'^[0-9]{1,3}$' then raise exception 'Crate quantities must be whole numbers';end if;
  q:=(item->>'quantity')::integer;
  if q not between 1 and 999 then raise exception 'Crate quantities must be between 1 and 999';end if;
  if v_key='unique' then
   update public.bf_ranked_inventory set unique_crates=unique_crates-q where user_id=uid and unique_crates>=q;
   if not found then raise exception 'Not enough Unique Crates to escrow this offer';end if;
   v_key:='unique';item:=jsonb_build_object('key','unique','name','Unique Crate');
  elsif v_key='mythic_plus' then
   update public.bf_ranked_inventory set mythic_plus=mythic_plus-q where user_id=uid and mythic_plus>=q;
   if not found then raise exception 'Not enough Mythic+ Crates to escrow this offer';end if;
   item:=jsonb_build_object('key','mythic_plus','name','Mythic+ Crate');
  else
   if not exists(select 1 from public.bf_crate_types where key=v_key) then raise exception 'Unknown crate type';end if;
   update public.bf_crate_inventory set quantity=quantity-q,updated_at=clock_timestamp()
    where user_id=uid and crate_key=v_key and quantity>=q;
   if not found then raise exception 'Not enough unopened crates to escrow this offer';end if;
   select jsonb_build_object('key',key,'name',name) into item from public.bf_crate_types where key=v_key;
  end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'crate',v_key,q);
  crates_out:=crates_out||jsonb_build_array(item||jsonb_build_object('quantity',q));
 end loop;
 for text_item in select value from jsonb_array_elements_text(coalesce(b->'vouchers','[]'::jsonb)) loop
  v_id:=text_item::uuid;
  select * into voucher from public.bf_ranked_custom_requests where id=v_id and user_id=uid
   and status in('available','rejected') for update;
  if voucher.id is null then raise exception 'Only unused custom-card vouchers can be traded';end if;
  prior:=voucher.status;
  update public.bf_ranked_custom_requests set status='in_market' where id=v_id;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity,previous_status)
   values(p_listing,p_offer,uid,'voucher',v_id::text,1,prior);
  vouchers_out:=vouchers_out||jsonb_build_array(jsonb_build_object('id',v_id,'source',voucher.source,
   'month',voucher.month,'period_kind',voucher.period_kind,'name','Custom-card voucher'));
 end loop;
 select count(*) into n from public.bf_trade_escrow where owner_id=uid and
  ((p_listing is not null and listing_id=p_listing) or (p_offer is not null and offer_id=p_offer));
 if n=0 and not p_allow_empty then raise exception 'Add at least one item to the trade bundle';end if;
 return jsonb_build_object('coins',coins,'cells',cells,'variant_tokens',tokens,
  'cards',cards_out,'variants',variants_out,'crates',crates_out,'vouchers',vouchers_out);
end$$;

create function public.bf_trade_settle(p_listing uuid,p_offer uuid,p_accept boolean,p_owner_filter uuid default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare listing public.bf_trade_listings;offer public.bf_trade_offers;e public.bf_trade_escrow;
 dest uuid;wkey text;snap jsonb;existing public.cards;newcard public.cards;v_id uuid;target_card uuid;
begin
 if p_listing is not null then select * into listing from public.bf_trade_listings where id=p_listing;end if;
 if p_offer is not null then select * into offer from public.bf_trade_offers where id=p_offer;end if;
 for e in select * from public.bf_trade_escrow
  where ((p_listing is not null and listing_id=p_listing) or (p_offer is not null and offer_id=p_offer))
   and (p_owner_filter is null or owner_id=p_owner_filter)
  order by id for update
 loop
  if not p_accept then dest:=e.owner_id;
  elsif e.listing_id is not null then dest:=listing.buyer_id;
  elsif e.owner_id=offer.buyer_id then dest:=offer.seller_id;
  else dest:=offer.buyer_id;end if;
  if dest is null then raise exception 'Trade recipient is missing';end if;
  snap:=e.snapshot;
  if e.asset_type='coins' then
   insert into public.bf_wallets(user_id) values(dest) on conflict do nothing;
   update public.bf_wallets set balance=balance+e.quantity,updated_at=clock_timestamp() where user_id=dest;
   wkey:='trade:'||case when p_accept then 'transfer:' else 'return:' end||
    coalesce(p_listing,p_offer)::text||':'||coalesce(p_offer,'00000000-0000-0000-0000-000000000000'::uuid)::text||':'||e.owner_id::text||':'||gen_random_uuid();
   insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(dest,wkey,'trade',e.quantity,jsonb_build_object('listing_id',p_listing,'offer_id',p_offer,
     'action',case when p_accept then 'transfer_received' else 'escrow_returned' end)) on conflict do nothing;
  elsif e.asset_type='fusion_cell' then
   insert into public.bf_care_wallets(user_id) values(dest) on conflict do nothing;
   update public.bf_care_wallets set fusion_cells=fusion_cells+e.quantity where user_id=dest;
  elsif e.asset_type='variant_token' then
   insert into public.bf_ranked_inventory(user_id) values(dest) on conflict do nothing;
   update public.bf_ranked_inventory set variant_tokens=variant_tokens+e.quantity where user_id=dest;
  elsif e.asset_type='crate' then
   if e.asset_id='unique' then
    insert into public.bf_ranked_inventory(user_id) values(dest) on conflict do nothing;
    update public.bf_ranked_inventory set unique_crates=unique_crates+e.quantity where user_id=dest;
   elsif e.asset_id='mythic_plus' then
    insert into public.bf_ranked_inventory(user_id) values(dest) on conflict do nothing;
    update public.bf_ranked_inventory set mythic_plus=mythic_plus+e.quantity where user_id=dest;
   else
    insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(dest,e.asset_id,e.quantity)
     on conflict(user_id,crate_key) do update set quantity=bf_crate_inventory.quantity+excluded.quantity,updated_at=clock_timestamp();
   end if;
  elsif e.asset_type='card' then
   if not p_accept or dest=e.owner_id then
    update public.cards set copies=copies+e.quantity where id=(e.asset_id)::uuid and owner_id=e.owner_id;
    if not found then raise exception 'A card held in escrow is missing';end if;
   else
    if snap->>'source_catalog_id' is not null then
     select * into existing from public.cards where owner_id=dest and source_catalog_id=(snap->>'source_catalog_id')::uuid for update;
    elsif snap->>'discovery_identity' is not null then
     select * into existing from public.cards where owner_id=dest and discovery_identity=snap->>'discovery_identity'
      and category=snap->>'category' for update;
    end if;
    if existing.id is not null then
     if existing.copies+e.quantity>99 then raise exception 'Recipient card copy limit would be exceeded';end if;
     update public.cards set copies=copies+e.quantity where id=existing.id;
    else
     insert into public.cards(owner_id,name,image_path,element,power,category,description,recipe,copies,crop_x,crop_y,
      secondary_element,rarity,source_catalog_id,species,art_seed,discovery_identity,shared_name,shared_image_path,
      fusion_duplicate_confirmed,tertiary_element)
     values(dest,snap->>'name',nullif(snap->>'image_path',''),snap->>'element',(snap->>'power')::integer,
      snap->>'category',snap->>'description',snap->'recipe',e.quantity,
      nullif(snap->>'crop_x','')::integer,nullif(snap->>'crop_y','')::integer,
      snap->>'secondary_element',snap->>'rarity',nullif(snap->>'source_catalog_id','')::uuid,
      snap->>'species',nullif(snap->>'art_seed','')::integer,snap->>'discovery_identity',
      snap->>'shared_name',snap->>'shared_image_path',coalesce((snap->>'fusion_duplicate_confirmed')::boolean,false),
      snap->>'tertiary_element') returning * into newcard;
    end if;
   end if;
  elsif e.asset_type='variant' then
   v_id:=e.asset_id::uuid;
   if p_accept and dest<>e.owner_id and exists(select 1 from public.bf_variant_ownership where user_id=dest and variant_id=v_id) then
    raise exception 'Recipient already owns this variant';
   end if;
   insert into public.bf_variant_ownership(user_id,variant_id) values(dest,v_id) on conflict do nothing;
   if not p_accept and nullif(snap->>'equipped_card_id','') is not null then
    target_card:=(snap->>'equipped_card_id')::uuid;
    if exists(select 1 from public.cards where id=target_card and owner_id=dest)
      and not exists(select 1 from public.bf_variant_equips where card_id=target_card) then
     insert into public.bf_variant_equips(card_id,user_id,variant_id) values(target_card,dest,v_id) on conflict do nothing;
    end if;
   end if;
  elsif e.asset_type='voucher' then
   v_id:=e.asset_id::uuid;
   if not p_accept or dest=e.owner_id then
    update public.bf_ranked_custom_requests set status=coalesce(e.previous_status,'available')
     where id=v_id and user_id=e.owner_id and status='in_market';
   else
    if exists(select 1 from public.bf_ranked_custom_requests r where r.user_id=dest
      and r.month=(select month from public.bf_ranked_custom_requests where id=v_id)
      and r.period_kind=(select period_kind from public.bf_ranked_custom_requests where id=v_id)
      and r.source='ranked') then raise exception 'Recipient already has a voucher from this Ranked period';end if;
    update public.bf_ranked_custom_requests set user_id=dest,status='available',admin_note=null
     where id=v_id and user_id=e.owner_id and status='in_market';
    if not found then raise exception 'A voucher in escrow is missing';end if;
   end if;
  end if;
  delete from public.bf_trade_escrow where id=e.id;
 end loop;
end$$;

create function public.bf_trade_market_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();inventory jsonb;card_items jsonb;variant_items jsonb;crate_items jsonb;voucher_items jsonb;
 listings jsonb;my_listings jsonb;offers jsonb;
begin
 if uid is null then raise exception 'Sign in to use the Trading Market';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'identity',
   case when c.source_catalog_id is not null then 'animal:'||c.source_catalog_id::text else c.discovery_identity end,
   'name',coalesce(nullif(c.shared_name,''),c.name),'category',c.category,'rarity',c.rarity,'element',c.element,
   'secondary_element',c.secondary_element,'tertiary_element',c.tertiary_element,'power',c.power,
   'quantity',c.copies-1) order by coalesce(nullif(c.shared_name,''),c.name),c.id),'[]')
 into card_items from public.cards c where c.owner_id=uid and c.copies>1
  and not exists(select 1 from public.bf_companions cp where cp.card_id=c.id)
  and not exists(select 1 from public.bf_care_active ca where ca.card_id=c.id)
  and not exists(select 1 from public.bf_care_breeding cb where cb.card_id=c.id);
 select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'label',v.label,
  'parent_name',public.bf_variant_parent(v.parent_identity),'image_path',v.image_path,
  'ranked_prize',v.ranked_prize,'raid_event_id',v.raid_event_id) order by v.label),'[]')
 into variant_items from public.bf_card_variants v join public.bf_variant_ownership o on o.variant_id=v.id
  where o.user_id=uid;
 select coalesce(jsonb_agg(jsonb_build_object('key',c.key,'name',c.name,'quantity',i.quantity)
  order by c.name),'[]') into crate_items from public.bf_crate_inventory i
  join public.bf_crate_types c on c.key=i.crate_key where i.user_id=uid and i.quantity>0;
 crate_items:=crate_items||jsonb_build_array(
  jsonb_build_object('key','mythic_plus','name','Mythic+ Crate','quantity',coalesce((select mythic_plus from public.bf_ranked_inventory where user_id=uid),0)),
  jsonb_build_object('key','unique','name','Unique Crate','quantity',coalesce((select unique_crates from public.bf_ranked_inventory where user_id=uid),0)));
 select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'name','Custom-card voucher','source',v.source,
   'month',v.month,'period_kind',v.period_kind,'status',v.status) order by v.month desc nulls last,v.id desc),'[]')
 into voucher_items from public.bf_ranked_custom_requests v where v.user_id=uid and v.status in('available','rejected');
 select jsonb_build_object('coins',coalesce((select balance from public.bf_wallets where user_id=uid),0),
  'cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=uid),0),
  'variant_tokens',coalesce((select variant_tokens from public.bf_ranked_inventory where user_id=uid),0),
  'cards',card_items,'variants',variant_items,'crates',crate_items,'vouchers',voucher_items) into inventory;
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'seller_username',p.username,'seller_avatar',p.avatar_url,
  'seller_id',case when l.seller_id=uid then null else l.seller_id end,'title',l.title,'description',l.description,
  'assets',l.assets,'created_at',l.created_at,'is_mine',l.seller_id=uid,
  'offer_count',case when l.seller_id=uid then (select count(*) from public.bf_trade_offers o where o.listing_id=l.id and o.status in('pending_seller','pending_buyer')) else null end)
  order by l.created_at desc),'[]') into listings
 from (select * from public.bf_trade_listings where status='active' order by created_at desc limit 100) l
 join public.profiles p on p.id=l.seller_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'title',l.title,'description',l.description,
  'assets',l.assets,'status',l.status,'buyer_username',bp.username,'created_at',l.created_at,
  'updated_at',l.updated_at,'completed_at',l.completed_at) order by l.updated_at desc),'[]')
 into my_listings from (select * from public.bf_trade_listings where seller_id=uid order by updated_at desc limit 50) l
 left join public.profiles bp on bp.id=l.buyer_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'listing_id',o.listing_id,'listing_title',l.title,
  'buyer_id',case when o.buyer_id=uid then null else o.buyer_id end,
  'seller_id',case when o.seller_id=uid then null else o.seller_id end,
  'buyer_username',bp.username,'seller_username',sp.username,'status',o.status,
  'buyer_assets',o.buyer_assets,'seller_assets',o.seller_assets,'counter_count',o.counter_count,
  'created_at',o.created_at,'updated_at',o.updated_at,'is_buyer',o.buyer_id=uid,
  'is_seller',o.seller_id=uid,'listing_active',l.status='active')
  order by o.updated_at desc),'[]') into offers
 from (select * from public.bf_trade_offers where buyer_id=uid or seller_id=uid order by updated_at desc limit 100) o
 join public.bf_trade_listings l on l.id=o.listing_id
 join public.profiles bp on bp.id=o.buyer_id join public.profiles sp on sp.id=o.seller_id;
 return jsonb_build_object('server_time',clock_timestamp(),'inventory',inventory,'listings',listings,
  'my_listings',my_listings,'offers',offers);
end$$;

create function public.bf_trade_market_action(p_action text,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();req uuid;old public.bf_trade_actions;listing public.bf_trade_listings;
 offer public.bf_trade_offers;new_offer public.bf_trade_offers;listing_id uuid;offer_id uuid;
 actor_bundle jsonb;bundle jsonb;title_value text;description_value text;result jsonb;other_id uuid;turn integer;
begin
 if uid is null then raise exception 'Sign in to use the Trading Market';end if;
 req:=nullif(p_payload->>'request_id','')::uuid;
 if req is null then raise exception 'A unique trade request ID is required';end if;
 perform pg_advisory_xact_lock(hashtextextended('trade-request:'||uid||':'||req,0));
 select * into old from public.bf_trade_actions where user_id=uid and request_id=req;
 if old.request_id is not null then
  if old.action<>p_action or old.payload<>p_payload then raise exception 'This request ID belongs to another trade action';end if;
  return old.result||jsonb_build_object('state',public.bf_trade_market_state(),'already_applied',true);
 end if;
 if p_action='create_listing' then
  perform public.bf_trade_lock_pair(uid,uid);
  title_value:=trim(coalesce(p_payload->>'title',''));description_value:=trim(coalesce(p_payload->>'description',''));
  if length(title_value) not between 1 and 80 or length(description_value)>500 then raise exception 'Use a title up to 80 characters and description up to 500';end if;
  insert into public.bf_trade_listings(seller_id,title,description) values(uid,title_value,description_value) returning * into listing;
  bundle:=public.bf_trade_hold_bundle(uid,p_payload->'assets',listing.id,null,false);
  update public.bf_trade_listings set assets=bundle,updated_at=clock_timestamp() where id=listing.id;
  result:=jsonb_build_object('listing_id',listing.id,'message','Listing posted. Items are held safely until it trades or you withdraw it.');
 elsif p_action='withdraw_listing' then
  listing_id:=(p_payload->>'listing_id')::uuid;
  select * into listing from public.bf_trade_listings where id=listing_id;
  if listing.id is null or listing.seller_id<>uid then raise exception 'You can only take down your own listing';end if;
  perform public.bf_trade_lock_pair(uid,listing.seller_id);
  select * into listing from public.bf_trade_listings where id=listing_id for update;
  if listing.status<>'active' then raise exception 'This listing is no longer active';end if;
  perform public.bf_trade_settle(listing.id,null,false,null);
   for offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.status in('pending_seller','pending_buyer') for update loop
   perform public.bf_trade_settle(null,offer.id,false,null);
   update public.bf_trade_offers set status='cancelled',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
  end loop;
  update public.bf_trade_listings set status='withdrawn',updated_at=clock_timestamp() where id=listing.id;
  result:=jsonb_build_object('listing_id',listing.id,'message','Listing removed and its items returned.');
 elsif p_action='make_offer' then
  listing_id:=(p_payload->>'listing_id')::uuid;
  select * into listing from public.bf_trade_listings where id=listing_id;
  if listing.id is null or listing.status<>'active' then raise exception 'This listing is no longer available';end if;
  if listing.seller_id=uid then raise exception 'You cannot offer on your own listing';end if;
  perform public.bf_trade_lock_pair(uid,listing.seller_id);
  select * into listing from public.bf_trade_listings where id=listing_id for update;
  if listing.status<>'active' then raise exception 'This listing is no longer available';end if;
  insert into public.bf_trade_offers(listing_id,buyer_id,seller_id,status) values(listing.id,uid,listing.seller_id,'pending_seller') returning * into offer;
  bundle:=public.bf_trade_hold_bundle(uid,p_payload->'assets',null,offer.id,false);
  update public.bf_trade_offers set buyer_assets=bundle,updated_at=clock_timestamp() where id=offer.id;
  insert into public.bf_trade_revisions(offer_id,turn,actor_id,buyer_assets,seller_assets) values(offer.id,1,uid,bundle,'{}');
  result:=jsonb_build_object('offer_id',offer.id,'message','Offer sent. Your items are held until the offer is accepted, declined, withdrawn, or countered.');
 elsif p_action in('accept_offer','decline_offer','counter_offer','cancel_offer') then
  offer_id:=(p_payload->>'offer_id')::uuid;
  select * into offer from public.bf_trade_offers where id=offer_id;
  if offer.id is null then raise exception 'Trade offer not found';end if;
  perform public.bf_trade_lock_pair(offer.buyer_id,offer.seller_id);
  select * into offer from public.bf_trade_offers where id=offer_id for update;
  select * into listing from public.bf_trade_listings where id=offer.listing_id for update;
  if p_action='accept_offer' then
   if listing.status<>'active' then raise exception 'This listing is no longer active';end if;
   if offer.status='pending_seller' then
    if uid<>offer.seller_id then raise exception 'Only the seller can accept this offer';end if;
   elsif offer.status='pending_buyer' then
    if uid<>offer.buyer_id then raise exception 'Only the buyer can accept this counteroffer';end if;
     if not exists(select 1 from public.bf_trade_escrow e where e.offer_id=offer.id and e.owner_id=offer.buyer_id) then
     bundle:=public.bf_trade_hold_bundle(uid,offer.buyer_assets,null,offer.id,false);
     update public.bf_trade_offers set buyer_assets=bundle where id=offer.id;
    end if;
   else raise exception 'This offer is no longer awaiting your response';end if;
   update public.bf_trade_listings set buyer_id=offer.buyer_id,accepted_offer_id=offer.id,
    status='completed',completed_at=clock_timestamp(),updated_at=clock_timestamp() where id=listing.id;
   perform public.bf_trade_settle(listing.id,offer.id,true,null);
   update public.bf_trade_offers set status='accepted',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
    for new_offer in select o.* from public.bf_trade_offers o where o.listing_id=listing.id and o.id<>offer.id
     and o.status in('pending_seller','pending_buyer') for update loop
    perform public.bf_trade_settle(null,new_offer.id,false,null);
    update public.bf_trade_offers set status='cancelled',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=new_offer.id;
   end loop;
   result:=jsonb_build_object('offer_id',offer.id,'message','Trade completed. Both players’ items were transferred.');
  elsif p_action='decline_offer' then
   if offer.status='pending_seller' and uid=offer.seller_id then
    perform public.bf_trade_settle(null,offer.id,false,null);
   elsif offer.status='pending_buyer' and uid=offer.buyer_id then
    perform public.bf_trade_settle(null,offer.id,false,null);
   else raise exception 'You cannot decline this offer at its current step';end if;
   update public.bf_trade_offers set status='declined',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
   result:=jsonb_build_object('offer_id',offer.id,'message','Offer declined; escrowed items were returned.');
  elsif p_action='cancel_offer' then
   if offer.status='pending_seller' and uid=offer.buyer_id then
    perform public.bf_trade_settle(null,offer.id,false,null);
   elsif offer.status='pending_buyer' and uid=offer.seller_id then
    perform public.bf_trade_settle(null,offer.id,false,null);
   else raise exception 'Only the player who proposed the current offer can withdraw it';end if;
   update public.bf_trade_offers set status='withdrawn',updated_at=clock_timestamp(),settled_at=clock_timestamp() where id=offer.id;
   result:=jsonb_build_object('offer_id',offer.id,'message','Offer withdrawn and escrowed items returned.');
  else
   if offer.counter_count>=20 then raise exception 'This offer has reached its counteroffer limit';end if;
   if offer.status='pending_seller' and uid=offer.seller_id then
    perform public.bf_trade_settle(null,offer.id,false,offer.seller_id);
    bundle:=public.bf_trade_hold_bundle(uid,p_payload->'assets',null,offer.id,true);
    update public.bf_trade_offers set seller_assets=bundle,status='pending_buyer',counter_count=counter_count+1,updated_at=clock_timestamp()
     where id=offer.id returning * into offer;
   elsif offer.status='pending_buyer' and uid=offer.buyer_id then
    perform public.bf_trade_settle(null,offer.id,false,offer.buyer_id);
    bundle:=public.bf_trade_hold_bundle(uid,p_payload->'assets',null,offer.id,true);
    update public.bf_trade_offers set buyer_assets=bundle,status='pending_seller',counter_count=counter_count+1,updated_at=clock_timestamp()
     where id=offer.id returning * into offer;
   else raise exception 'Only the player asked to respond can counter this offer';end if;
   if offer.buyer_assets='{}' and offer.seller_assets='{}' then raise exception 'A counteroffer must contain at least one item';end if;
   turn:=offer.counter_count+1;
   insert into public.bf_trade_revisions(offer_id,turn,actor_id,buyer_assets,seller_assets)
    values(offer.id,turn,uid,offer.buyer_assets,offer.seller_assets);
   result:=jsonb_build_object('offer_id',offer.id,'message','Counteroffer sent. Your items are escrowed while the other player responds.');
  end if;
 elsif p_action='cancel_listing' then
  raise exception 'Use withdraw_listing to return and remove an active post';
 else raise exception 'Unknown Trading Market action';end if;
 result:=result||jsonb_build_object('state',public.bf_trade_market_state(),'already_applied',false);
 insert into public.bf_trade_actions(user_id,request_id,action,payload,result) values(uid,req,p_action,p_payload,result);
 return result;
end$$;

revoke all on function public.bf_trade_lock_pair(uuid,uuid),
 public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean),
 public.bf_trade_settle(uuid,uuid,boolean,uuid),
 public.bf_economy_action_base(text,jsonb),
 public.bf_purchase_crate_inventory(uuid,integer,text),
 public.bf_open_crate_inventory(uuid,integer,text),
 public.bf_trade_market_state(),
 public.bf_trade_market_action(text,jsonb)
 from public,anon,authenticated;
grant execute on function public.bf_purchase_crate_inventory(uuid,integer,text),
 public.bf_open_crate_inventory(uuid,integer,text),
 public.bf_trade_market_state(),
 public.bf_trade_market_action(text,jsonb)
 to authenticated;

commit;
