begin;

create table if not exists public.bf_fusion_art_retry_wallet (
  user_id uuid primary key references auth.users(id) on delete cascade,
  credits integer not null default 0 check (credits >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.bf_fusion_art_retry_requests (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  card_id uuid not null references public.cards(id) on delete cascade,
  status text not null check (status in ('reserved','completed','refunded')),
  image_path text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (user_id, request_id)
);
create index if not exists bf_fusion_art_retry_requests_expiry_idx
  on public.bf_fusion_art_retry_requests(user_id, created_at)
  where status='reserved';
alter table public.bf_fusion_art_retry_wallet enable row level security;
alter table public.bf_fusion_art_retry_requests enable row level security;
revoke all on public.bf_fusion_art_retry_wallet, public.bf_fusion_art_retry_requests from public, anon, authenticated;
grant all on public.bf_fusion_art_retry_wallet, public.bf_fusion_art_retry_requests to service_role;

create or replace function public.bf_fusion_art_retry_server(p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $function$
declare
  uid uuid;
  request uuid;
  card uuid;
  fusion public.cards;
  request_row public.bf_fusion_art_retry_requests;
  parent_names text[];
  credits_now integer;
  expired_count integer;
  v_image_path text;
  destination text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service only';end if;
  uid:=(p_data->>'user_id')::uuid;
  if uid is null then raise exception 'User is required';end if;
  perform pg_advisory_xact_lock(hashtextextended('fusion-art-retries:'||uid::text,0));

  update public.bf_fusion_art_retry_requests
    set status='refunded'
    where user_id=uid and status='reserved' and created_at<now()-interval '30 minutes';
  get diagnostics expired_count=row_count;
  if expired_count>0 then
    insert into public.bf_fusion_art_retry_wallet(user_id,credits)
      values(uid,expired_count)
      on conflict(user_id) do update set credits=public.bf_fusion_art_retry_wallet.credits+excluded.credits,
        updated_at=now();
  end if;
  insert into public.bf_fusion_art_retry_wallet(user_id,credits)
    values(uid,0) on conflict(user_id) do nothing;

  if p_action='balance' then
    select credits into credits_now from public.bf_fusion_art_retry_wallet where user_id=uid;
    return jsonb_build_object('credits',credits_now);
  elsif p_action='reserve' then
    request:=(p_data->>'request_id')::uuid;
    card:=(p_data->>'card_id')::uuid;
    if request is null or card is null then raise exception 'Request and fusion are required';end if;
    select * into fusion from public.cards
      where id=card and owner_id=uid and category='Fusion' and copies>0 for update;
    if fusion.id is null then raise exception 'Choose a fusion in your collection';end if;

    select * into request_row from public.bf_fusion_art_retry_requests
      where user_id=uid and request_id=request for update;
    if request_row.user_id is not null then
      if request_row.card_id<>card then raise exception 'Request ID belongs to another fusion';end if;
      if request_row.status='completed' then
        select credits into credits_now from public.bf_fusion_art_retry_wallet where user_id=uid;
        return jsonb_build_object('already_completed',true,'image_path',request_row.image_path,
          'credits',credits_now,'ingredients','[]'::jsonb);
      elsif request_row.status='reserved' then
        null;
      else
        update public.bf_fusion_art_retry_wallet set credits=credits-1,updated_at=now()
          where user_id=uid and credits>0 returning credits into credits_now;
        if not found then raise exception 'No Cloudflare artwork retry credits remain';end if;
        update public.bf_fusion_art_retry_requests set status='reserved',image_path=null,
          created_at=now(),completed_at=null
          where user_id=uid and request_id=request returning * into request_row;
      end if;
    else
      update public.bf_fusion_art_retry_wallet set credits=credits-1,updated_at=now()
        where user_id=uid and credits>0 returning credits into credits_now;
      if not found then raise exception 'No Cloudflare artwork retry credits remain';end if;
      insert into public.bf_fusion_art_retry_requests(user_id,request_id,card_id,status)
        values(uid,request,card,'reserved') returning * into request_row;
    end if;

    if jsonb_typeof(fusion.recipe->'parents')='array' then
      select array_agg(parent.name order by ingredient.ordinality)
        into parent_names
        from jsonb_array_elements_text(fusion.recipe->'parents') with ordinality ingredient(id,ordinality)
        join public.cards parent on parent.id=ingredient.id::uuid and parent.owner_id=uid
          and parent.category in('Animal','Fusion');
    end if;
    if coalesce(cardinality(parent_names),0) not in(2,3) then
      parent_names:=array[fusion.name,'creature'];
    end if;
    select credits into credits_now from public.bf_fusion_art_retry_wallet where user_id=uid;
    return jsonb_build_object('reserved',true,'card_id',card,'card_name',fusion.name,
      'ingredients',to_jsonb(parent_names),'credits',credits_now);
  elsif p_action='complete' then
    request:=(p_data->>'request_id')::uuid;
    card:=(p_data->>'card_id')::uuid;
    v_image_path:=p_data->>'image_path';
    destination:=uid::text||'/'||card::text||'/cloudflare-retries/'||request::text||'.jpg';
    if v_image_path is distinct from destination then raise exception 'Artwork path is not valid for this retry';end if;
    select * into request_row from public.bf_fusion_art_retry_requests
      where user_id=uid and request_id=request and card_id=card for update;
    if request_row.user_id is null then raise exception 'Artwork retry was not reserved';end if;
    if request_row.status='completed' then
      select credits into credits_now from public.bf_fusion_art_retry_wallet where user_id=uid;
      return jsonb_build_object('image_path',request_row.image_path,'credits',credits_now,'already_completed',true);
    end if;
    if request_row.status<>'reserved' then raise exception 'Artwork retry reservation expired';end if;
    update public.cards set image_path=v_image_path,crop_x=50,crop_y=50
      where id=card and owner_id=uid and category='Fusion' and copies>0;
    if not found then raise exception 'Fusion is no longer in your collection';end if;
    update public.bf_fusion_art_retry_requests set status='completed',image_path=v_image_path,
      completed_at=now() where user_id=uid and request_id=request;
    select credits into credits_now from public.bf_fusion_art_retry_wallet where user_id=uid;
    return jsonb_build_object('image_path',v_image_path,'credits',credits_now);
  elsif p_action='release' then
    request:=(p_data->>'request_id')::uuid;
    update public.bf_fusion_art_retry_requests set status='refunded'
      where user_id=uid and request_id=request and status='reserved';
    if found then
      update public.bf_fusion_art_retry_wallet set credits=credits+1,updated_at=now()
        where user_id=uid returning credits into credits_now;
    else
      select credits into credits_now from public.bf_fusion_art_retry_wallet where user_id=uid;
    end if;
    return jsonb_build_object('credits',coalesce(credits_now,0));
  end if;
  raise exception 'Unknown artwork retry action';
end $function$;
revoke all on function public.bf_fusion_art_retry_server(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_fusion_art_retry_server(text,jsonb) to service_role;

alter table public.bf_store_orders drop constraint if exists bf_store_orders_sku_check;
alter table public.bf_store_orders add constraint bf_store_orders_sku_check
  check (sku=any(array[
    'coins-20000','custom-voucher','fusion-cells-5','fusion-cells-20','fusion-cells-50',
    'coin-shield-1','coin-shield-3','coin-shield-10','daily-spin-paid','supporter-30',
    'mythic-fusion','devotional-pack-30','cloudflare-art-retries'
  ]::text[]));

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check;
alter table public.bf_store_orders add constraint bf_store_orders_check check (
  buyer_eligibility_confirmed_at is null or price_cents=case sku
    when 'coins-20000' then 500*quantity
    when 'custom-voucher' then 500*quantity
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
    else null::integer
  end
);

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check1;
alter table public.bf_store_orders add constraint bf_store_orders_check1 check (
  case when sku=any(array[
    'supporter-30','mythic-fusion','devotional-pack-30'
  ]::text[]) then quantity=1 else quantity between 1 and 10 end
);

do $patch_store$
declare definition text;anchor text;replacement text;
begin
  select pg_get_functiondef('public.bf_store_server(text,jsonb)'::regprocedure) into definition;
  if position('when ''cloudflare-art-retries'' then base_price:=100;' in definition)=0 then
    anchor:='   when ''daily-spin-paid'' then base_price:=100;';
    if position(anchor in definition)=0 then raise exception 'Store price insertion point was not found';end if;
    definition:=replace(definition,anchor,
      anchor||chr(10)||'   when ''cloudflare-art-retries'' then base_price:=100;');
  end if;

  anchor:='if p_data->>''sku'' in(''coin-shield-1'',''coin-shield-3'',''coin-shield-10'',''supporter-30'',''mythic-fusion'',''devotional-pack-30'') then';
  replacement:='if p_data->>''sku'' in(''supporter-30'',''mythic-fusion'',''devotional-pack-30'') then';
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store quantity pricing insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
    definition:=replace(definition,
      'if q<>1 then raise exception ''Choose one fixed Coin Shield pack'';end if;'||chr(10),'');
  end if;
  definition:=replace(definition,
    'expected:=round(base_price::numeric*q*(100-5*(q-1))/100)::integer;',
    'expected:=base_price*q;');
  definition:=replace(definition,
    'expected:=round(base_price::numeric*q*(100-least(25,5*(q-1)))/100)::integer;',
    'expected:=base_price*q;');
  if position('least(25,5*(q-1))' in definition)>0 or position('100-5*(q-1)' in definition)>0 then
    raise exception 'A legacy store discount formula remains in the live function';
  end if;

  anchor:='amount integer; receipt text; bal bigint; q integer; expected integer; base_price integer; shield_count integer;';
  if position('base_amount integer; bonus integer;' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store bonus declaration insertion point was not found';end if;
    definition:=replace(definition,anchor,
      'amount integer; receipt text; bal bigint; q integer; expected integer; base_price integer; shield_count integer; base_amount integer; bonus integer;');
  end if;

  anchor:='amount:=20000*o.quantity;';
  replacement:='base_amount:=20000*o.quantity;'||chr(10)||
    '    bonus:=round(base_amount::numeric*least(25,5*(o.quantity-1))/100)::integer;'||chr(10)||
    '    amount:=base_amount+bonus;';
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Coin bonus insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
  end if;
  definition:=replace(definition,
    'jsonb_build_object(''order_id'',o.id));',
    'jsonb_build_object(''order_id'',o.id,''base_coins'',base_amount,''bonus_coins'',bonus,''bonus_percent'',case when base_amount>0 then round(bonus*100.0/base_amount)::integer else 0 end));');
  definition:=replace(definition,
    'o.result:=jsonb_build_object(''coins'',amount,''balance'',bal);',
    'o.result:=jsonb_build_object(''coins'',amount,''base_coins'',base_amount,''bonus_coins'',bonus,''balance'',bal);');

  anchor:='shield_count:=case o.sku when ''coin-shield-1'' then 1 when ''coin-shield-3'' then 3 else 10 end;';
  replacement:='base_amount:=(case o.sku when ''coin-shield-1'' then 1 when ''coin-shield-3'' then 3 else 10 end)*o.quantity;'||chr(10)||
    '    bonus:=case when o.quantity>=7 then 5 when o.quantity>=4 then 3 when o.quantity>=2 then 1 else 0 end;'||chr(10)||
    '    shield_count:=base_amount+bonus;';
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Coin Shield bonus insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
  end if;
  definition:=replace(definition,
    'o.result:=jsonb_build_object(''coin_shields'',shield_count,''balance'',amount);',
    'o.result:=jsonb_build_object(''coin_shields'',shield_count,''base_coin_shields'',base_amount,''bonus_coin_shields'',bonus,''balance'',amount);');

  anchor:='amount:=case o.sku when ''fusion-cells-5'' then 5 when ''fusion-cells-20'' then 20 else 50 end*o.quantity;';
  replacement:='base_amount:=(case o.sku when ''fusion-cells-5'' then 5 when ''fusion-cells-20'' then 20 else 50 end)*o.quantity;'||chr(10)||
    '    bonus:=case when o.quantity>=7 then 5 when o.quantity>=4 then 3 when o.quantity>=2 then 1 else 0 end;'||chr(10)||
    '    amount:=base_amount+bonus;';
  if position(replacement in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Fusion Cell bonus insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
  end if;
  definition:=replace(definition,
    'o.result:=jsonb_build_object(''fusion_cells'',amount,''balance'',bal);',
    'o.result:=jsonb_build_object(''fusion_cells'',amount,''base_fusion_cells'',base_amount,''bonus_fusion_cells'',bonus,''balance'',bal);');

  anchor:='   o.result:=public.bf_ai_devotional_pack_grant(o.user_id,o.id);'||chr(10)||'  else';
  replacement:='   o.result:=public.bf_ai_devotional_pack_grant(o.user_id,o.id);'||chr(10)||
    '  elsif o.sku=''cloudflare-art-retries'' then'||chr(10)||
    '   insert into public.bf_fusion_art_retry_wallet(user_id,credits) values(o.user_id,5*o.quantity)'||chr(10)||
    '    on conflict(user_id) do update set credits=public.bf_fusion_art_retry_wallet.credits+excluded.credits,updated_at=now()'||chr(10)||
    '    returning credits into bal;'||chr(10)||
    '   o.result:=jsonb_build_object(''artwork_retry_credits'',5*o.quantity,''balance'',bal);'||chr(10)||
    '  else';
  if position('elsif o.sku=''cloudflare-art-retries'' then' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store artwork-credit fulfillment insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
  end if;
  if position('elsif o.sku=''cloudflare-art-retries'' then' in definition)=0 then
    raise exception 'Store artwork-credit fulfillment patch failed';
  end if;
  execute definition;
end $patch_store$;

notify pgrst,'reload schema';
commit;
