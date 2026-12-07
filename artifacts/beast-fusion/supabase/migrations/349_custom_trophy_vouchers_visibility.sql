begin;

alter table public.bf_trophy_catalog
  add column if not exists is_public boolean not null default true,
  add column if not exists owner_id uuid references public.profiles(id) on delete cascade;

alter table public.bf_trophy_catalog
  drop constraint if exists bf_trophy_catalog_image_path_format;
alter table public.bf_trophy_catalog
  add constraint bf_trophy_catalog_image_path_format check (
    image_path ~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp|gif)$'
    or image_path ~ '^custom-trophies/[0-9a-fA-F-]{36}/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp|gif)$'
  );

alter table public.bf_ranked_custom_requests
  add column if not exists is_public boolean not null default false;

create table if not exists public.bf_custom_trophy_vouchers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid not null unique references public.bf_store_orders(id) on delete cascade,
  status text not null default 'available' check (status in ('available','pending','rejected','approved')),
  name text,
  image_path text,
  is_public boolean not null default false,
  admin_note text,
  trophy_id uuid references public.bf_trophy_catalog(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  check (name is null or length(trim(name)) between 1 and 80),
  check (image_path is null or image_path ~ '^custom-trophies/[0-9a-fA-F-]{36}/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp|gif)$')
);

create index if not exists bf_custom_trophy_vouchers_user_status_idx
  on public.bf_custom_trophy_vouchers(user_id,status);

revoke all on public.bf_custom_trophy_vouchers from anon, authenticated;

drop policy if exists bf_custom_trophy_art_insert on storage.objects;
create policy bf_custom_trophy_art_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'catalog-art'
    and (storage.foldername(name))[1] = 'custom-trophies'
    and (storage.foldername(name))[2] = auth.uid()::text
    and owner_id = auth.uid()::text
    and metadata->>'mimetype' in ('image/png','image/jpeg','image/webp','image/gif')
    and case when coalesce(metadata->>'size','') ~ '^[0-9]+$'
      then (metadata->>'size')::bigint between 1 and 8388608 else false end
  );

alter table public.bf_store_orders drop constraint if exists bf_store_orders_sku_check;
alter table public.bf_store_orders add constraint bf_store_orders_sku_check check (sku = any(array[
  'coins-20000','custom-voucher','custom-trophy-voucher','fusion-cells-5','fusion-cells-20','fusion-cells-50',
  'coin-shield-1','coin-shield-3','coin-shield-10','daily-spin-paid','supporter-30','mythic-fusion',
  'devotional-pack-30','cloudflare-art-retries'
]::text[]));

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check;
alter table public.bf_store_orders add constraint bf_store_orders_check check (
  buyer_eligibility_confirmed_at is null or price_cents = case sku
    when 'coins-20000' then 500*quantity
    when 'custom-voucher' then 500*quantity
    when 'custom-trophy-voucher' then 200
    when 'fusion-cells-5' then 100*quantity
    when 'fusion-cells-20' then 300*quantity
    when 'fusion-cells-50' then 500*quantity
    when 'coin-shield-1' then 100*quantity
    when 'coin-shield-3' then 200*quantity
    when 'coin-shield-10' then 500*quantity
    when 'daily-spin-paid' then 100*quantity
    when 'supporter-30' then 500
    when 'mythic-fusion' then 200
    when 'devotional-pack-30' then 1000
    when 'cloudflare-art-retries' then 100*quantity
    else null
  end
);

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check1;
alter table public.bf_store_orders add constraint bf_store_orders_check1 check (
  case when sku in ('supporter-30','mythic-fusion','devotional-pack-30','custom-trophy-voucher')
    then quantity=1 else quantity between 1 and 10 end
);

create table if not exists public.bf_custom_public_card_details (
  catalog_id uuid primary key references public.bf_animal_catalog(id) on delete cascade,
  request_id uuid not null unique references public.bf_ranked_custom_requests(id) on delete cascade,
  description text not null,
  secondary_element text,
  tertiary_element text,
  crop_x integer not null default 50 check (crop_x between 0 and 100),
  crop_y integer not null default 50 check (crop_y between 0 and 100)
);
revoke all on public.bf_custom_public_card_details from anon, authenticated;

create or replace function public.bf_custom_public_card_details_apply()
returns trigger language plpgsql security definer
set search_path to 'public','pg_temp'
as $function$
declare details public.bf_custom_public_card_details;
begin
  if new.source_catalog_id is not null then
    select * into details from public.bf_custom_public_card_details d where d.catalog_id=new.source_catalog_id;
    if found then
      new.description:=details.description;
      new.secondary_element:=details.secondary_element;
      new.tertiary_element:=details.tertiary_element;
      new.crop_x:=details.crop_x;
      new.crop_y:=details.crop_y;
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists bf_card_identity_z_custom_details on public.cards;
create trigger bf_card_identity_z_custom_details
  before insert on public.cards
  for each row execute function public.bf_custom_public_card_details_apply();

create or replace view public.bf_active_animal_catalog as
select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
from public.bf_animal_catalog a
left join public.bf_shared_defaults d on d.identity='animal:'||a.id
where not coalesce(d.retired,false)
  and not exists(select 1 from public.bf_custom_public_card_details custom where custom.catalog_id=a.id);

create or replace view public.bf_crate_animal_pool as
select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
from public.bf_active_animal_catalog a
where not coalesce((select d.exclusive from public.bf_shared_defaults d
  where d.identity='animal:'||a.id::text),false)
  and (not (select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or exists(select 1 from public.bf_shared_defaults d
      where d.identity='animal:'||a.id::text and nullif(trim(d.image_path),'') is not null))
union all
select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,a.scientific_name,a.source_url
from public.bf_animal_catalog a
join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
where not coalesce(d.retired,false) and not coalesce(d.exclusive,false)
  and (not (select p.art_only from public.bf_catalog_presentation p where p.singleton)
    or nullif(trim(d.image_path),'') is not null);

do $store_patch$
declare definition text; anchor text; replacement text;
begin
  definition:=pg_get_functiondef('public.bf_store_server(text,jsonb)'::regprocedure);
  anchor:=$a$when 'custom-voucher' then base_price:=500;$a$;
  if position(anchor in definition)=0 then raise exception 'Store price mapping changed; inspect before applying custom trophy voucher support'; end if;
  definition:=replace(definition,anchor,anchor||E'\n   when ''custom-trophy-voucher'' then base_price:=200;');
  anchor:=$a$if p_data->>'sku' in('supporter-30','mythic-fusion','devotional-pack-30') then$a$;
  if position(anchor in definition)=0 then raise exception 'Store fixed-offer validation changed'; end if;
  definition:=replace(definition,anchor,$a$if p_data->>'sku' in('supporter-30','mythic-fusion','devotional-pack-30','custom-trophy-voucher') then$a$);
  anchor:=$a$  elsif o.sku like 'coin-shield-%' then$a$;
  replacement:=$a$  elsif o.sku='custom-trophy-voucher' then
   insert into public.bf_custom_trophy_vouchers(user_id,order_id)
    values(o.user_id,o.id) returning id into v;
   o.result:=jsonb_build_object('trophy_voucher_id',v);
  elsif o.sku like 'coin-shield-%' then$a$;
  if position(anchor in definition)=0 then raise exception 'Store fulfillment branch changed'; end if;
  definition:=replace(definition,anchor,replacement);
  execute definition;

  definition:=pg_get_functiondef('public.bf_store_state()'::regprocedure);
  anchor:=$a$    'vouchers',coalesce((
      select jsonb_agg(to_jsonb(c)) from public.bf_ranked_custom_requests c
      where user_id=auth.uid() and source='paid'
    ),'[]'::jsonb)$a$;
  replacement:=$a$    'vouchers',coalesce((
      select jsonb_agg(to_jsonb(c)) from public.bf_ranked_custom_requests c
      where user_id=auth.uid() and source='paid'
    ),'[]'::jsonb),
    'trophy_vouchers',coalesce((
      select jsonb_agg(jsonb_build_object('id',v.id,'status',v.status,'name',v.name,
        'image_path',v.image_path,'is_public',v.is_public,'admin_note',v.admin_note,'trophy_id',v.trophy_id)
        order by v.created_at desc)
      from public.bf_custom_trophy_vouchers v where v.user_id=auth.uid()
    ),'[]'::jsonb)$a$;
  if position(anchor in definition)=0 then raise exception 'Store state response changed'; end if;
  execute replace(definition,anchor,replacement);

  definition:=pg_get_functiondef('public.bf_admin_shop_item_label(text)'::regprocedure);
  anchor:=$a$    when 'custom-voucher' then 'Custom-card voucher'$a$;
  if position(anchor in definition)=0 then raise exception 'Admin shop item list changed'; end if;
  execute replace(definition,anchor,anchor||E'\n    when ''custom-trophy-voucher'' then ''Custom-trophy voucher''');

  definition:=pg_get_functiondef('public.bf_admin_shop_gift_grant(uuid,uuid,integer,text,integer)'::regprocedure);
  anchor:=$a$if p_sku in ('supporter-30','mythic-fusion','devotional-pack-30') and p_quantity<>1 then$a$;
  if position(anchor in definition)=0 then raise exception 'Admin shop gift quantity validation changed'; end if;
  definition:=replace(definition,anchor,$a$if p_sku in ('supporter-30','mythic-fusion','devotional-pack-30','custom-trophy-voucher') and p_quantity<>1 then$a$);
  anchor:=$a$    when 'custom-voucher' then 500$a$;
  if position(anchor in definition)=0 then raise exception 'Admin gift price mapping changed'; end if;
  definition:=replace(definition,anchor,anchor||E'\n    when ''custom-trophy-voucher'' then 200');
  anchor:=$a$    item_result:=case when p_quantity=1 then jsonb_build_object('voucher_id',voucher_ids[1])
      else jsonb_build_object('voucher_ids',to_jsonb(voucher_ids)) end;

  elsif p_sku in ('fusion-cells-5','fusion-cells-20','fusion-cells-50') then$a$;
  replacement:=$a$    item_result:=case when p_quantity=1 then jsonb_build_object('voucher_id',voucher_ids[1])
      else jsonb_build_object('voucher_ids',to_jsonb(voucher_ids)) end;

  elsif p_sku='custom-trophy-voucher' then
    insert into public.bf_custom_trophy_vouchers(user_id,order_id) values(p_user,order_row.id)
      returning id into voucher_id;
    item_result:=jsonb_build_object('trophy_voucher_id',voucher_id);

  elsif p_sku in ('fusion-cells-5','fusion-cells-20','fusion-cells-50') then$a$;
  if position(anchor in definition)=0 then raise exception 'Admin gift fulfillment branch changed'; end if;
  execute replace(definition,anchor,replacement);
end
$store_patch$;

create or replace function public.bf_custom_trophy_submit(
  p_voucher_id uuid,p_name text,p_image_path text,p_is_public boolean default false
) returns jsonb
language plpgsql security definer
set search_path to 'public','pg_temp'
as $function$
declare uid uuid:=auth.uid(); voucher public.bf_custom_trophy_vouchers;
begin
  if uid is null then raise exception 'Sign in to submit a trophy'; end if;
  select * into voucher from public.bf_custom_trophy_vouchers
   where id=p_voucher_id and user_id=uid for update;
  if voucher.id is null or voucher.status not in ('available','rejected') then
    raise exception 'An available trophy voucher is required';
  end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then
    raise exception 'Enter a trophy name between 1 and 80 characters';
  end if;
  if p_image_path !~ ('^custom-trophies/'||uid::text||'/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp|gif)$')
    or not exists(
      select 1 from storage.objects o
      where o.bucket_id='catalog-art' and o.name=p_image_path
        and (storage.foldername(o.name))[1]='custom-trophies'
        and (storage.foldername(o.name))[2]=uid::text
        and o.owner_id=uid::text
        and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif')
        and case when coalesce(o.metadata->>'size','') ~ '^[0-9]+$'
          then (o.metadata->>'size')::bigint between 1 and 8388608 else false end
    ) then raise exception 'Upload valid trophy art (PNG, JPEG, WebP, or GIF up to 8 MB) first';
  end if;
  update public.bf_custom_trophy_vouchers set status='pending',name=trim(p_name),
    image_path=p_image_path,is_public=coalesce(p_is_public,false),admin_note=null,reviewed_at=null
    where id=voucher.id;
  return jsonb_build_object('request_id',voucher.id,'status','pending');
end
$function$;

create or replace function public.bf_admin_custom_trophy_requests()
returns jsonb language plpgsql security definer
set search_path to 'public','pg_temp'
as $function$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'user_id',v.user_id,
    'username',p.username,'status',v.status,'name',v.name,'image_path',v.image_path,
    'is_public',v.is_public,'admin_note',v.admin_note,'created_at',v.created_at,'trophy_id',v.trophy_id)
    order by v.created_at),'[]'::jsonb)
    from public.bf_custom_trophy_vouchers v join public.profiles p on p.id=v.user_id
    where v.status='pending');
end
$function$;

create or replace function public.bf_admin_custom_trophy_review(p_id uuid,p_approve boolean,p_note text)
returns void language plpgsql security definer
set search_path to 'public','pg_temp'
as $function$
declare v public.bf_custom_trophy_vouchers; trophy public.bf_trophy_catalog;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  select * into v from public.bf_custom_trophy_vouchers where id=p_id for update;
  if v.id is null then raise exception 'Trophy submission not found'; end if;
  if v.status<>'pending' then return; end if;
  if not p_approve and length(trim(coalesce(p_note,'')))=0 then
    raise exception 'Add a note explaining what should change';
  end if;
  if p_approve then
    insert into public.bf_trophy_catalog(name,image_path,active,created_by,is_public,owner_id)
      values(v.name,v.image_path,true,v.user_id,v.is_public,case when v.is_public then null else v.user_id end)
      returning * into trophy;
    insert into public.bf_player_trophies(user_id,trophy_id,quantity)
      values(v.user_id,trophy.id,1)
      on conflict(user_id,trophy_id) do update
        set quantity=bf_player_trophies.quantity+1,acquired_at=clock_timestamp();
  end if;
  update public.bf_custom_trophy_vouchers set status=case when p_approve then 'approved' else 'rejected' end,
    admin_note=case when p_approve then null else left(trim(p_note),1000) end,
    trophy_id=trophy.id,reviewed_at=clock_timestamp() where id=v.id;
end
$function$;

grant execute on function public.bf_custom_trophy_submit(uuid,text,text,boolean) to authenticated;
grant execute on function public.bf_admin_custom_trophy_requests() to authenticated;
grant execute on function public.bf_admin_custom_trophy_review(uuid,boolean,text) to authenticated;

do $visibility_patch$
declare definition text; anchor text; replacement text;
begin
  definition:=pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  anchor:=$a$image_path=coalesce(nullif(p_payload->>'image_path',''),voucher.image_path),admin_note=null where id=voucher.id;$a$;
  replacement:=$a$image_path=coalesce(nullif(p_payload->>'image_path',''),voucher.image_path),
   is_public=coalesce((p_payload->>'is_public')::boolean,false),admin_note=null where id=voucher.id;$a$;
  if position(anchor in definition)=0 then raise exception 'Custom-card submission changed; inspect bf_ranked_action'; end if;
  execute replace(definition,anchor,replacement);

  definition:=pg_get_functiondef('public.bf_ranked_custom_review(uuid,boolean,text)'::regprocedure);
  definition:=replace(definition,$a$declare r public.bf_ranked_custom_requests;c public.cards;$a$,
    $a$declare r public.bf_ranked_custom_requests;c public.cards;animal public.bf_animal_catalog;$a$);
  anchor:=$a$ if p_approve then
  insert into public.cards(owner_id,name,image_path,element,power,category,description,rarity,
   secondary_element,tertiary_element,crop_x,crop_y)
  values(r.user_id,r.name,'shared:'||r.image_path,r.element,r.power,'Animal',r.description,r.rarity,
   r.secondary_element,r.tertiary_element,r.crop_x,r.crop_y) returning * into c;
 end if;$a$;
  replacement:=$a$ if p_approve then
  if r.is_public then
    insert into public.bf_animal_catalog(name,element,power,rarity,species)
      values(r.name,r.element,r.power,r.rarity,r.name) returning * into animal;
    insert into public.bf_shared_defaults(identity,name,image_path,element,power,rarity,exclusive)
      values('animal:'||animal.id::text,r.name,r.image_path,r.element,r.power,r.rarity,false);
    insert into public.bf_custom_public_card_details(catalog_id,request_id,description,
      secondary_element,tertiary_element,crop_x,crop_y)
      values(animal.id,r.id,r.description,r.secondary_element,r.tertiary_element,r.crop_x,r.crop_y);
    insert into public.cards(owner_id,name,image_path,element,power,category,description,rarity,
      secondary_element,tertiary_element,crop_x,crop_y,source_catalog_id)
      values(r.user_id,r.name,'shared:'||r.image_path,r.element,r.power,'Animal',r.description,r.rarity,
        r.secondary_element,r.tertiary_element,r.crop_x,r.crop_y,animal.id) returning * into c;
  else
    insert into public.cards(owner_id,name,image_path,element,power,category,description,rarity,
      secondary_element,tertiary_element,crop_x,crop_y)
    values(r.user_id,r.name,'shared:'||r.image_path,r.element,r.power,'Animal',r.description,r.rarity,
      r.secondary_element,r.tertiary_element,r.crop_x,r.crop_y) returning * into c;
  end if;
 end if;$a$;
  if position(anchor in definition)=0 then raise exception 'Custom-card approval changed; inspect bf_ranked_custom_review'; end if;
  execute replace(definition,anchor,replacement);

  definition:=pg_get_functiondef('public.bf_trophy_state()'::regprocedure);
  anchor:=$a$'id',id,'name',name,'image_path',image_path,'active',active,'created_at',created_at
    ) order by name,id), '[]'::jsonb) from public.bf_trophy_catalog),$a$;
  replacement:=$a$'id',id,'name',name,'image_path',image_path,'active',active,'created_at',created_at,
      'is_public',is_public,'owner_id',owner_id
    ) order by name,id), '[]'::jsonb) from public.bf_trophy_catalog
      where is_public or owner_id=uid),$a$;
  if position(anchor in definition)=0 then raise exception 'Trophy state changed'; end if;
  execute replace(definition,anchor,replacement);

  definition:=pg_get_functiondef('public.bf_trophy_buy(uuid)'::regprocedure);
  anchor:=$a$where id=spotlight_id and active$a$;
  if position(anchor in definition)=0 then raise exception 'Trophy roll selection changed'; end if;
  definition:=replace(definition,$a$where id=spotlight_id and active$a$,$a$where id=spotlight_id and active and is_public$a$);
  definition:=replace(definition,$a$where active and id<>spotlight_id$a$,$a$where active and is_public and id<>spotlight_id$a$);
  definition:=replace(definition,$a$where active
      order by random(),id$a$,$a$where active and is_public
      order by random(),id$a$);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_ensure_daily_spotlight()'::regprocedure);
  definition:=replace(definition,$a$where c.active$a$,$a$where c.active and c.is_public$a$);
  definition:=replace(definition,$a$from public.bf_trophy_catalog where active;$a$,$a$from public.bf_trophy_catalog where active and is_public;$a$);
  definition:=replace(definition,$a$where c.id = selected_trophy_id and c.active$a$,$a$where c.id = selected_trophy_id and c.active and c.is_public$a$);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_profile_showcase(uuid)'::regprocedure);
  anchor:=$a$where f.user_id=p_profile$a$;
  if position(anchor in definition)=0 then raise exception 'Trophy showcase changed'; end if;
  execute replace(definition,anchor,$a$where f.user_id=p_profile and (c.is_public or p_profile=auth.uid())$a$);

  definition:=pg_get_functiondef('public.bf_admin_trophy_list()'::regprocedure);
  anchor:=$a$'active',active,'created_at',created_at$a$;
  if position(anchor in definition)=0 then raise exception 'Admin trophy list changed'; end if;
  execute replace(definition,anchor,$a$'active',active,'created_at',created_at,'is_public',is_public,'owner_id',owner_id$a$);

  definition:=pg_get_functiondef('public.bf_admin_community_weekly_goal_save(jsonb)'::regprocedure);
  anchor:=$a$where t.id = reward_key_value and t.active;$a$;
  if position(anchor in definition)=0 then raise exception 'Community-goal trophy reward selection changed'; end if;
  execute replace(definition,anchor,$a$where t.id = reward_key_value and t.active and t.is_public;$a$);

  definition:=pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  anchor:=$a$where p.user_id=uid and p.quantity>0;$a$;
  if position(anchor in definition)=0 then raise exception 'Trading Market trophy inventory changed'; end if;
  execute replace(definition,anchor,$a$where p.user_id=uid and p.quantity>0 and c.is_public;$a$);

  definition:=pg_get_functiondef('public.bf_trade_hold_bundle(uuid,jsonb,uuid,uuid,boolean)'::regprocedure);
  anchor:=$a$from public.bf_trophy_catalog tc where tc.id=v_id;$a$;
  if position(anchor in definition)=0 then raise exception 'Trophy escrow changed'; end if;
  execute replace(definition,anchor,$a$from public.bf_trophy_catalog tc where tc.id=v_id and tc.is_public;$a$);

  definition:=pg_get_functiondef('public.bf_inbox_send(jsonb)'::regprocedure);
  anchor:=$a$select to_jsonb(t) into template from public.bf_trophy_catalog t where t.id=(g->>'key')::uuid;$a$;
  replacement:=$a$select to_jsonb(t) into template from public.bf_trophy_catalog t
      where t.id=(g->>'key')::uuid and (t.is_public or (aud='player' and t.owner_id=target));$a$;
  if position(anchor in definition)=0 then raise exception 'Admin trophy gift validation changed'; end if;
  definition:=replace(definition,anchor,replacement);
  anchor:=$a$if g->>'key' in ('supporter-30','mythic-fusion','devotional-pack-30') and qty<>1 then$a$;
  if position(anchor in definition)=0 then raise exception 'Admin shop gift message validation changed'; end if;
  definition:=replace(definition,anchor,$a$if g->>'key' in ('supporter-30','mythic-fusion','devotional-pack-30','custom-trophy-voucher') and qty<>1 then$a$);
  execute definition;
end
$visibility_patch$;

create or replace function public.bf_custom_public_card_details_apply()
returns trigger language plpgsql security definer
set search_path to 'public','pg_temp'
as $function$
declare details public.bf_custom_public_card_details;
begin
  if new.source_catalog_id is not null then
    select * into details from public.bf_custom_public_card_details d where d.catalog_id=new.source_catalog_id;
    if found then
      new.description:=details.description;
      new.secondary_element:=details.secondary_element;
      new.tertiary_element:=details.tertiary_element;
      new.crop_x:=details.crop_x;
      new.crop_y:=details.crop_y;
    end if;
  end if;
  return new;
end
$function$;

notify pgrst,'reload schema';
commit;
