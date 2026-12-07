begin;

create table if not exists public.bf_trophy_catalog (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  image_path text not null,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint bf_trophy_catalog_image_path_format check (image_path ~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$')
);

create table if not exists public.bf_player_trophies (
  user_id uuid not null references public.profiles(id) on delete cascade,
  trophy_id uuid not null references public.bf_trophy_catalog(id),
  quantity integer not null check (quantity > 0),
  acquired_at timestamptz not null default clock_timestamp(),
  primary key (user_id, trophy_id)
);
create index if not exists bf_player_trophies_trophy_idx on public.bf_player_trophies(trophy_id, user_id);

create table if not exists public.bf_trophy_favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  slot smallint not null check (slot between 1 and 5),
  trophy_id uuid not null references public.bf_trophy_catalog(id),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, slot),
  unique (user_id, trophy_id)
);

create table if not exists public.bf_trophy_purchases (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  trophy_id uuid not null references public.bf_trophy_catalog(id),
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id)
);

alter table public.bf_trophy_catalog enable row level security;
alter table public.bf_player_trophies enable row level security;
alter table public.bf_trophy_favorites enable row level security;
alter table public.bf_trophy_purchases enable row level security;
revoke all on public.bf_trophy_catalog, public.bf_player_trophies, public.bf_trophy_favorites, public.bf_trophy_purchases from public, anon, authenticated;

alter table public.bf_coin_events drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
  check (kind = any(array['match','level','hourly','daily','crate','minigame','care','admin','paid_store',
    'bible','market','trade','supporter','raffle','trophy_purchase']::text[]));

create or replace function public.bf_trophy_state()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to view your trophies'; end if;
  return jsonb_build_object(
    'balance',coalesce((select balance from public.bf_wallets where user_id=uid),0),
    'catalog',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'image_path',image_path,
      'active',active,'created_at',created_at) order by name,id),'[]'::jsonb) from public.bf_trophy_catalog),
    'owned',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'image_path',c.image_path,
      'active',c.active,'created_at',c.created_at,'quantity',p.quantity) order by c.name,c.id),'[]'::jsonb)
      from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
      where p.user_id=uid and p.quantity>0),
    'favorite_ids',(select coalesce(jsonb_agg(trophy_id order by slot),'[]'::jsonb)
      from public.bf_trophy_favorites where user_id=uid)
  );
end $$;

create or replace function public.bf_trophy_buy(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();prior public.bf_trophy_purchases;prize public.bf_trophy_catalog;
  balance_now bigint;old_quantity integer:=0;new_quantity integer;outcome jsonb;
begin
  if uid is null then raise exception 'Sign in to use the Trophy Machine'; end if;
  if p_request_id is null then raise exception 'A purchase request ID is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-buy:'||uid::text,0));
  select * into prior from public.bf_trophy_purchases where user_id=uid and request_id=p_request_id;
  if prior.user_id is not null then
    return prior.result||jsonb_build_object('already_applied',true);
  end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select balance into balance_now from public.bf_wallets where user_id=uid for update;
  if balance_now<10000 then raise exception 'A Trophy Machine roll costs 10,000 coins'; end if;
  select * into prize from public.bf_trophy_catalog where active
    order by random(),id limit 1;
  if prize.id is null then raise exception 'The Trophy Machine has no active prizes yet'; end if;
  select coalesce(quantity,0) into old_quantity from public.bf_player_trophies
    where user_id=uid and trophy_id=prize.id for update;
  if not found then old_quantity:=0; end if;
  update public.bf_wallets set balance=balance-10000,updated_at=clock_timestamp() where user_id=uid;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'trophy-machine:'||p_request_id::text,'trophy_purchase',-10000,
      jsonb_build_object('trophy_id',prize.id,'trophy_name',prize.name,'price',10000));
  insert into public.bf_player_trophies(user_id,trophy_id,quantity)
    values(uid,prize.id,1)
    on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+1,acquired_at=clock_timestamp()
    returning quantity into new_quantity;
  outcome:=jsonb_build_object(
    'trophy',jsonb_build_object('id',prize.id,'name',prize.name,'image_path',prize.image_path,
      'active',prize.active,'created_at',prize.created_at),
    'duplicate',old_quantity>0,'quantity',new_quantity,'coins_remaining',balance_now-10000,
    'already_applied',false
  );
  insert into public.bf_trophy_purchases(user_id,request_id,trophy_id,result)
    values(uid,p_request_id,prize.id,outcome);
  return outcome;
end $$;

create or replace function public.bf_trophy_set_favorites(p_trophy_ids uuid[])
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();ids uuid[]:=coalesce(p_trophy_ids,'{}'::uuid[]);
begin
  if uid is null then raise exception 'Sign in to update your trophy shelf'; end if;
  if cardinality(ids)>5 then raise exception 'Choose up to five trophy favorites'; end if;
  if cardinality(ids)<>(select count(distinct x) from unnest(ids) as items(x)) then
    raise exception 'A trophy can only appear once on your profile'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trade-owner:'||uid::text,0));
  if exists(select 1 from unnest(ids) x where not exists(
      select 1 from public.bf_player_trophies p where p.user_id=uid and p.trophy_id=x and p.quantity>0)) then
    raise exception 'You can only feature trophies in your collection'; end if;
  delete from public.bf_trophy_favorites where user_id=uid;
  insert into public.bf_trophy_favorites(user_id,slot,trophy_id)
    select uid,ordinality::smallint,trophy_id from unnest(ids) with ordinality as chosen(trophy_id,ordinality);
  return jsonb_build_object('favorite_ids',to_jsonb(ids));
end $$;

create or replace function public.bf_trophy_profile_showcase(p_profile uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'image_path',c.image_path,
    'active',c.active,'created_at',c.created_at) order by f.slot),'[]'::jsonb)
  from public.bf_trophy_favorites f
  join public.bf_player_trophies p on p.user_id=f.user_id and p.trophy_id=f.trophy_id and p.quantity>0
  join public.bf_trophy_catalog c on c.id=f.trophy_id
  where f.user_id=p_profile
$$;

create or replace function public.bf_admin_trophy_list()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'image_path',image_path,
    'active',active,'created_at',created_at) order by created_at desc,id),'[]'::jsonb)
    from public.bf_trophy_catalog);
end $$;

create or replace function public.bf_admin_trophy_save(
  p_trophy_id uuid, p_name text, p_image_path text, p_active boolean default true
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare saved public.bf_trophy_catalog;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then raise exception 'Trophy name must be 1–80 characters'; end if;
  if p_image_path is null or p_image_path !~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$'
     or not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=p_image_path) then
    raise exception 'Upload a valid trophy image before saving'; end if;
  if p_trophy_id is null then
    insert into public.bf_trophy_catalog(name,image_path,active,created_by)
      values(trim(p_name),p_image_path,coalesce(p_active,true),auth.uid()) returning * into saved;
  else
    update public.bf_trophy_catalog set name=trim(p_name),image_path=p_image_path,
      active=coalesce(p_active,true),updated_at=clock_timestamp()
      where id=p_trophy_id returning * into saved;
    if saved.id is null then raise exception 'Trophy not found'; end if;
  end if;
  return jsonb_build_object('id',saved.id,'name',saved.name,'image_path',saved.image_path,
    'active',saved.active,'created_at',saved.created_at);
end $$;

do $migration$
declare definition text; old_text text; new_text text;
begin
  -- Extend the current escrow implementation without replacing its existing
  -- card, crate, voucher, and equipped-variant rules.
  definition:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  old_text:=$old$b-ARRAY['cards','coins','cells','variants','variant_tokens','crates','vouchers']$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade escrow bundle validation'; end if;
  definition:=replace(definition,old_text,$new$b-ARRAY['cards','coins','cells','variants','variant_tokens','crates','vouchers','trophies']$new$);
  old_text:=$old$array['cards','variants','crates','vouchers']$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade escrow item-list validation'; end if;
  definition:=replace(definition,old_text,$new$array['cards','variants','crates','vouchers','trophies']$new$);
  old_text:=$old$vouchers_out jsonb:='[]';$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade escrow result variables'; end if;
  definition:=replace(definition,old_text,$new$vouchers_out jsonb:='[]';trophies_out jsonb:='[]';$new$);
  old_text:=$old$if (select count(*)<>count(distinct value) from jsonb_array_elements_text(coalesce(b->'vouchers','[]'::jsonb))) then raise exception 'List a voucher only once per bundle';end if;$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade voucher validation'; end if;
  definition:=replace(definition,old_text,old_text||$new$
 if (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(coalesce(b->'trophies','[]'::jsonb))) then raise exception 'List each trophy only once per bundle';end if;$new$);
  old_text:=$old$if coins>0 then$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade escrow funding section'; end if;
  definition:=replace(definition,old_text,$new$
 for item in select value from jsonb_array_elements(coalesce(b->'trophies','[]'::jsonb)) loop
  if coalesce(item->>'quantity','')!~'^[0-9]{1,9}$' then raise exception 'Trophy quantities must be whole numbers';end if;
  q:=(item->>'quantity')::integer;v_id:=(item->>'id')::uuid;
  if q<1 then raise exception 'Trophy quantities must be positive';end if;
  select quantity into available from public.bf_player_trophies
   where user_id=uid and trophy_id=v_id for update;
  if available is null or available<q then raise exception 'You no longer own that many copies of this trophy';end if;
  if available-q<1 and exists(select 1 from public.bf_trophy_favorites where user_id=uid and trophy_id=v_id) then
   raise exception 'Remove this trophy from your profile before trading your last copy';end if;
  update public.bf_player_trophies set quantity=quantity-q where user_id=uid and trophy_id=v_id;
  delete from public.bf_player_trophies where user_id=uid and trophy_id=v_id and quantity=0;
  select jsonb_build_object('id',c.id,'name',c.name,'image_path',c.image_path) into item
   from public.bf_trophy_catalog c where c.id=v_id;
  if item is null then raise exception 'Trophy not found';end if;
  insert into public.bf_trade_escrow(listing_id,offer_id,owner_id,asset_type,asset_id,quantity)
   values(p_listing,p_offer,uid,'trophy',v_id::text,q);
  trophies_out:=trophies_out||jsonb_build_array(item||jsonb_build_object('quantity',q));
 end loop;
 if coins>0 then$new$);
  old_text:=$old$'cards',cards_out,'variants',variants_out,'crates',crates_out,'vouchers',vouchers_out);$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade escrow result'; end if;
  definition:=replace(definition,old_text,$new$'cards',cards_out,'variants',variants_out,'crates',crates_out,'vouchers',vouchers_out,'trophies',trophies_out);$new$);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trade_settle(uuid,uuid,boolean,uuid)'::regprocedure);
  old_text:=$old$elsif e.asset_type='card' then$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trade settlement card branch'; end if;
  definition:=replace(definition,old_text,$new$elsif e.asset_type='trophy' then
    if not exists(select 1 from public.bf_trophy_catalog where id=e.asset_id::uuid) then
     raise exception 'A trophy held in escrow is missing';end if;
    insert into public.bf_player_trophies(user_id,trophy_id,quantity)
     values(dest,e.asset_id::uuid,e.quantity)
     on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+excluded.quantity,acquired_at=clock_timestamp();
   elsif e.asset_type='card' then$new$);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  old_text:=$old$voucher_items jsonb;$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trading inventory variables'; end if;
  definition:=replace(definition,old_text,$new$voucher_items jsonb;trophy_items jsonb;$new$);
  old_text:=$old$into voucher_items from public.bf_ranked_custom_requests v where v.user_id=uid and v.status in('available','rejected');$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trading voucher inventory query'; end if;
  definition:=replace(definition,old_text,old_text||$new$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'image_path',c.image_path,
    'active',c.active,'created_at',c.created_at,'quantity',p.quantity) order by c.name,c.id),'[]')
  into trophy_items from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
   where p.user_id=uid and p.quantity>0;$new$);
  old_text:=$old$'cards',card_items,'variants',variant_items,'crates',crate_items,'vouchers',voucher_items) into inventory;$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected trading inventory result'; end if;
  definition:=replace(definition,old_text,$new$'cards',card_items,'variants',variant_items,'crates',crate_items,'vouchers',voucher_items,'trophies',trophy_items) into inventory;$new$);
  execute definition;
end $migration$;

alter table public.bf_trade_escrow drop constraint if exists bf_trade_escrow_asset_type_check;
alter table public.bf_trade_escrow add constraint bf_trade_escrow_asset_type_check
  check (asset_type = any(array['card','coins','fusion_cell','variant','variant_token','crate','voucher','trophy']::text[]));

do $migration$
declare definition text; old_text text;
begin
  definition:=pg_get_functiondef('public.bf_inbox_send(jsonb)'::regprocedure);
  old_text:=$old$when 'card' then 99 when 'cosmetic' then 20 when 'crate' then 20 else 0 end;$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected Inbox gift quantity allowlist'; end if;
  definition:=replace(definition,old_text,$new$when 'card' then 99 when 'cosmetic' then 20 when 'crate' then 20 when 'trophy' then 99 else 0 end;$new$);
  old_text:=$old$elsif g->>'kind'='crate' then$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected Inbox gift crate branch'; end if;
  definition:=replace(definition,old_text,$new$elsif g->>'kind'='trophy' then
    select to_jsonb(t) into template from public.bf_trophy_catalog t where t.id=(g->>'key')::uuid;
    if template is null then raise exception 'Trophy not found';end if;
    gift_name:=template->>'name';
    elsif g->>'kind'='crate' then$new$);
  execute definition;

  definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old_text:=$old$  elsif g->>'kind'='cosmetic' then$old$;
  if position(old_text in definition)=0 then raise exception 'Unexpected Inbox gift claim branches'; end if;
  definition:=replace(definition,old_text,$new$  elsif g->>'kind'='trophy' then
   if not exists(select 1 from public.bf_trophy_catalog where id=(g->>'key')::uuid) then raise exception 'Gift trophy is no longer available';end if;
   insert into public.bf_player_trophies(user_id,trophy_id,quantity)
    values(uid,(g->>'key')::uuid,qty)
    on conflict(user_id,trophy_id) do update
     set quantity=bf_player_trophies.quantity+excluded.quantity,acquired_at=clock_timestamp();
  elsif g->>'kind'='cosmetic' then$new$);
  execute definition;
end $migration$;

revoke all on function public.bf_trophy_state(),public.bf_trophy_buy(uuid),public.bf_trophy_set_favorites(uuid[]),
  public.bf_trophy_profile_showcase(uuid),public.bf_admin_trophy_list(),
  public.bf_admin_trophy_save(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.bf_trophy_state(),public.bf_trophy_buy(uuid),public.bf_trophy_set_favorites(uuid[]),
  public.bf_trophy_profile_showcase(uuid),public.bf_admin_trophy_list(),
  public.bf_admin_trophy_save(uuid,text,text,boolean) to authenticated;
revoke all on function public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean),
  public.bf_trade_settle(uuid,uuid,boolean,uuid),public.bf_trade_market_state_unchecked() from public,anon,authenticated;
revoke all on function public.bf_inbox_send(jsonb),public.bf_inbox_claim(uuid) from public,anon,authenticated;
grant execute on function public.bf_inbox_send(jsonb),public.bf_inbox_claim(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
