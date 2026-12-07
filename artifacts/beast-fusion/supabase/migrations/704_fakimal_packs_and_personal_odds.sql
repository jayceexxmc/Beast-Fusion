begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Claims survive trades and deletion: a unique design never re-enters a pool.
create table public.bf_fakimal_unique_claims (
  catalog_id uuid primary key references public.bf_fakimal_catalog(id) on delete restrict,
  card_id uuid unique references public.cards(id) on delete set null,
  claimed_at timestamptz not null default clock_timestamp()
);
insert into public.bf_fakimal_unique_claims(catalog_id,card_id)
select fakimal_catalog_id,id from public.cards
where category='Fakimal' and rarity='one_of_one' and copies>0;

create table public.bf_fakimal_pack_odds (
  user_id uuid primary key references auth.users(id) on delete cascade,
  denominator integer not null default 7777 check(denominator between 1 and 7777),
  updated_at timestamptz not null default clock_timestamp()
);
create table public.bf_fakimal_odds_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  reduction integer not null check(reduction>0),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,event_key)
);
create table public.bf_fakimal_pack_purchases (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  currency text not null check(currency in ('coins','medals','gems','rp')),
  cost integer not null check(cost>0),
  denominator integer not null check(denominator between 1 and 7777),
  next_denominator integer not null check(next_denominator between 1 and 7777),
  jackpot boolean not null,
  card jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
alter table public.bf_fakimal_unique_claims enable row level security;
alter table public.bf_fakimal_pack_odds enable row level security;
alter table public.bf_fakimal_odds_events enable row level security;
alter table public.bf_fakimal_pack_purchases enable row level security;
revoke all on public.bf_fakimal_unique_claims,public.bf_fakimal_pack_odds,
  public.bf_fakimal_odds_events,public.bf_fakimal_pack_purchases from public,anon,authenticated;

create function public.bf_fakimal_reduce_odds(p_user uuid,p_event text,p_reduction integer)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_reduction<=0 then raise exception 'Invalid Fakimal odds reduction'; end if;
  insert into public.bf_fakimal_pack_odds(user_id) values(p_user) on conflict do nothing;
  perform 1 from public.bf_fakimal_pack_odds where user_id=p_user for update;
  insert into public.bf_fakimal_odds_events(user_id,event_key,reduction)
  values(p_user,p_event,p_reduction) on conflict do nothing;
  if found then
    update public.bf_fakimal_pack_odds
    set denominator=greatest(1,denominator-p_reduction),updated_at=clock_timestamp()
    where user_id=p_user;
  end if;
end $$;

create function public.bf_fakimal_claim_unique()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_claimed_card uuid;
begin
  if new.category<>'Fakimal' or new.rarity<>'one_of_one' or new.copies<=0 then return new; end if;
  insert into public.bf_fakimal_unique_claims(catalog_id,card_id)
  values(new.fakimal_catalog_id,new.id) on conflict(catalog_id) do nothing;
  if found then
    insert into public.bf_fakimal_pack_odds(user_id,denominator) values(new.owner_id,7777)
    on conflict(user_id) do update set denominator=7777,updated_at=clock_timestamp();
  else
    select card_id into v_claimed_card from public.bf_fakimal_unique_claims
    where catalog_id=new.fakimal_catalog_id;
    if v_claimed_card is distinct from new.id then
      raise exception 'This 1/1 Fakimal has already been awarded.';
    end if;
  end if;
  return new;
end $$;
create trigger bf_fakimal_claim_unique after insert or update of rarity,copies,fakimal_catalog_id
on public.cards for each row execute function public.bf_fakimal_claim_unique();

-- Inventory purchase receipts count paid packs, not free bonus packs or opens.
create function public.bf_fakimal_track_pack_purchase()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.bf_fakimal_reduce_odds(new.user_id,'main:'||new.request_id::text,10*new.quantity);
  return new;
end $$;
create trigger bf_fakimal_track_pack_purchase after insert on public.bf_crate_inventory_purchases
for each row execute function public.bf_fakimal_track_pack_purchase();

-- Preserve the current action implementation and its receipt/replay behavior.
do $migration$
declare v_definition text; v_old text; v_new text;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_old:='  insert into public.bf_complex_roguelite_requests(user_id,request_id,response) values(uid,p_request,replay);';
  v_new:=$replacement$  if p_action='buy_shop_item' and item->>'kind' in ('draft_pack','pack','ability_pack','ability_mythic_pack') then
    perform public.bf_fakimal_reduce_odds(uid,'rogue:'||p_request::text,10);
  end if;
  insert into public.bf_complex_roguelite_requests(user_id,request_id,response) values(uid,p_request,replay);$replacement$;
  if (length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old)<>1 then
    raise exception 'Roguelite purchase receipt changed; inspect before adding Fakimal odds';
  end if;
  execute replace(v_definition,v_old,v_new);
end $migration$;

create function public.bf_fakimal_shop_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'Sign in to view Fakimal packs.'; end if;
  return jsonb_build_object(
    'denominator',coalesce((select denominator from public.bf_fakimal_pack_odds where user_id=v_uid),7777),
    'regular_available',(select count(*) from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)),
    'unique_available',(select count(*) from public.bf_fakimal_catalog f
      where f.rarity='one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)),
    'balances',jsonb_build_object(
      'coins',coalesce((select balance from public.bf_wallets where user_id=v_uid),0),
      'medals',coalesce((select balance from public.bf_care_decathlon_medals where user_id=v_uid),0),
      'gems',coalesce((select balance from public.bf_trophy_wars_gems where user_id=v_uid),0),
      'rp',coalesce((select rogue_points from public.bf_complex_roguelite_runs
        where user_id=v_uid and status='active' order by created_at desc limit 1),0)),
    'prices',jsonb_build_object('coins',10000,'medals',500,'gems',100,'rp',1000),
    'last_purchase',(select to_jsonb(p)-'user_id' from public.bf_fakimal_pack_purchases p
      where p.user_id=v_uid order by p.created_at desc,p.request_id desc limit 1)
  );
end $$;

create function public.bf_buy_fakimal_pack(p_request uuid,p_currency text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_uid uuid:=auth.uid(); v_purchase public.bf_fakimal_pack_purchases;
  v_run public.bf_complex_roguelite_runs; v_fakimal public.bf_fakimal_catalog;
  v_card public.cards; v_cost integer; v_denominator integer; v_next integer;
  v_jackpot boolean:=false; v_card_json jsonb;
begin
  if v_uid is null then raise exception 'Sign in to buy a Fakimal pack.'; end if;
  if p_request is null or p_currency is null or p_currency not in ('coins','medals','gems','rp') then
    raise exception 'Choose a valid Fakimal pack payment.';
  end if;
  -- All retries, including a changed currency, resolve against one saved request.
  perform pg_advisory_xact_lock(hashtextextended('fakimal-request:'||v_uid::text||':'||p_request::text,704));
  select * into v_purchase from public.bf_fakimal_pack_purchases
    where user_id=v_uid and request_id=p_request;
  if found then
    if v_purchase.currency<>p_currency then raise exception 'This purchase used a different currency.'; end if;
    return jsonb_build_object('state',public.bf_fakimal_shop_state(),'purchase',to_jsonb(v_purchase)-'user_id');
  end if;
  -- Match existing run -> wallet -> account-odds lock ordering.
  if p_currency='rp' then
    select * into v_run from public.bf_complex_roguelite_runs
    where user_id=v_uid and status='active' order by created_at desc limit 1 for update;
    if not found then raise exception 'Start an active Rogue Run to spend RP.'; end if;
    if exists(select 1 from public.bf_complex_matches m
      where m.roguelite_run_id=v_run.id and m.status<>'complete'
        and m.status<>'completed' and m.status<>'cancelled') then
      raise exception 'Finish your current battle before buying this pack.';
    end if;
  end if;
  insert into public.bf_wallets(user_id) values(v_uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=v_uid for update;
  insert into public.bf_fakimal_pack_odds(user_id) values(v_uid) on conflict do nothing;
  select denominator into v_denominator from public.bf_fakimal_pack_odds where user_id=v_uid for update;
  -- Shared catalog lock serializes unique draws across accounts and other grants.
  -- A normal pool is required even when the personal counter reaches guarantee.
  select * into v_fakimal from public.bf_fakimal_catalog f
  where f.rarity<>'one_of_one' and f.complex_ability_id is not null
    and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
    and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
  order by random() limit 1 for update of f;
  if not found then raise exception 'Ordinary-rarity Fakimals have not been added yet. You have not been charged.'; end if;
  v_cost:=case p_currency when 'coins' then 10000 when 'medals' then 500 when 'gems' then 100 else 1000 end;
  if p_currency='coins' then
    update public.bf_wallets set balance=balance-v_cost,updated_at=clock_timestamp()
      where user_id=v_uid and balance>=v_cost;
  elsif p_currency='medals' then
    update public.bf_care_decathlon_medals set balance=balance-v_cost,updated_at=clock_timestamp()
      where user_id=v_uid and balance>=v_cost;
  elsif p_currency='gems' then
    update public.bf_trophy_wars_gems set balance=balance-v_cost,updated_at=clock_timestamp()
      where user_id=v_uid and balance>=v_cost;
  else
    update public.bf_complex_roguelite_runs set rogue_points=rogue_points-v_cost,updated_at=clock_timestamp()
      where id=v_run.id and rogue_points>=v_cost;
  end if;
  if not found then raise exception 'You do not have enough % for this pack.',p_currency; end if;
  if public.bf_random_int(v_denominator)=0 then
    -- Lock then recheck the claim after waiting, avoiding two winners of one design.
    for v_card_json in
      select jsonb_build_object('id',f.id) from public.bf_fakimal_catalog f
      where f.rarity='one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
      order by random()
    loop
      perform 1 from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid for update;
      if not exists(select 1 from public.bf_fakimal_unique_claims where catalog_id=(v_card_json->>'id')::uuid) then
        select * into v_fakimal from public.bf_fakimal_catalog where id=(v_card_json->>'id')::uuid;
        v_jackpot:=true;
        exit;
      end if;
    end loop;
  end if;
  select * into v_card from public.cards
  where owner_id=v_uid and fakimal_catalog_id=v_fakimal.id and category='Fakimal'
    and rarity<>'one_of_one'
  order by created_at,id limit 1 for update;
  if found then
    update public.cards set copies=copies+1 where id=v_card.id returning * into v_card;
  else
    insert into public.cards(owner_id,name,element,power,category,rarity,fakimal_catalog_id,
      complex_ability_id,image_path,copies,description)
    values(v_uid,v_fakimal.name,v_fakimal.element,v_fakimal.power,'Fakimal',v_fakimal.rarity,v_fakimal.id,
      v_fakimal.complex_ability_id,
      'shared:'||coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path),
      1,'Awarded from a Fakimal pack.')
    returning * into v_card;
  end if;
  if p_currency='rp' then
    update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,v_card.id),
      updated_at=clock_timestamp() where id=v_run.id;
    perform public.bf_roguelite_sync_card_copies(v_run.id);
  elsif p_currency='coins' then
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(v_uid,'fakimal-pack:'||p_request::text,'crate',-v_cost,
      jsonb_build_object('source','fakimal_pack','card_name',v_card.name,'card_id',v_card.id));
  end if;
  if v_jackpot then
    v_next:=7777;
    update public.bf_fakimal_pack_odds set denominator=v_next,updated_at=clock_timestamp() where user_id=v_uid;
  else
    perform public.bf_fakimal_reduce_odds(v_uid,'fakimal:'||p_request::text,
      case when p_currency='rp' then 100 else 10 end);
    select denominator into v_next from public.bf_fakimal_pack_odds where user_id=v_uid;
  end if;
  v_card_json:=to_jsonb(v_card)||jsonb_build_object('shared_image_path',
    coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path));
  insert into public.bf_fakimal_pack_purchases(user_id,request_id,currency,cost,denominator,next_denominator,jackpot,card)
  values(v_uid,p_request,p_currency,v_cost,v_denominator,v_next,v_jackpot,v_card_json)
  returning * into v_purchase;
  return jsonb_build_object('state',public.bf_fakimal_shop_state(),'purchase',to_jsonb(v_purchase)-'user_id');
end $$;

revoke all on function public.bf_fakimal_reduce_odds(uuid,text,integer),
  public.bf_fakimal_claim_unique(),public.bf_fakimal_track_pack_purchase(),
  public.bf_fakimal_shop_state(),public.bf_buy_fakimal_pack(uuid,text) from public,anon,authenticated;
grant execute on function public.bf_fakimal_shop_state(),public.bf_buy_fakimal_pack(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
