begin;

-- Keep the store order table's database constraints aligned with the server's
-- fixed-price Supporter Pack offer.
alter table public.bf_store_orders
  drop constraint if exists bf_store_orders_sku_check;
alter table public.bf_store_orders
  add constraint bf_store_orders_sku_check check (
    sku=any(array[
      'coins-20000','custom-voucher','fusion-cells-5','fusion-cells-20','fusion-cells-50',
      'coin-shield-1','coin-shield-3','coin-shield-10','daily-spin-paid','supporter-30'
    ])
  );
alter table public.bf_store_orders
  add constraint bf_store_orders_supporter_pack_price_check
  check (sku<>'supporter-30' or (quantity=1 and price_cents=500));

-- Reward fusions use active Mythic animals from all three elements. These
-- ingredients may be missing shared artwork; the awarded fusion is still
-- owned by its founder, who may submit its own art through the normal review.
create or replace function public.bf_mythic_triple_fusion_candidates()
returns table(air_id uuid,earth_id uuid,water_id uuid,discovery_identity text)
language sql stable security definer set search_path=public,pg_temp as $$
  with combinations as (
    select air.id as air_id,earth.id as earth_id,water.id as water_id,
      'fusion:'||public.bf_hash_token((
        select jsonb_agg(identity order by identity)::text
        from unnest(array[
          'animal:'||air.id::text,
          'animal:'||earth.id::text,
          'animal:'||water.id::text
        ]) as identities(identity)
      )) as discovery_identity
    from public.bf_animal_catalog air
    join public.bf_active_animal_catalog active_air on active_air.id=air.id
    cross join public.bf_animal_catalog earth
    join public.bf_active_animal_catalog active_earth on active_earth.id=earth.id
    cross join public.bf_animal_catalog water
    join public.bf_active_animal_catalog active_water on active_water.id=water.id
    where air.rarity='mythical' and air.element='Air'
      and earth.rarity='mythical' and earth.element='Earth'
      and water.rarity='mythical' and water.element='Water'
  )
  select c.air_id,c.earth_id,c.water_id,c.discovery_identity
  from combinations c
  where not exists (
    select 1 from public.bf_discoveries d
    where d.kind='fusion' and d.identity=c.discovery_identity
  )
$$;
revoke all on function public.bf_mythic_triple_fusion_candidates() from public,anon,authenticated,service_role;

create or replace function public.bf_triple_mythic_fusion_available()
returns boolean language sql security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.bf_mythic_triple_fusion_candidates())
$$;
revoke all on function public.bf_triple_mythic_fusion_available() from public,anon,authenticated;
grant execute on function public.bf_triple_mythic_fusion_available() to service_role;

create or replace function public.bf_blessed_fusion(p_user uuid,p_request uuid)
returns public.cards language plpgsql security definer set search_path=public,pg_temp as $$
declare
  candidate record;
  air public.bf_animal_catalog;
  earth public.bf_animal_catalog;
  water public.bf_animal_catalog;
  ingredients jsonb;
  key text;
  c public.cards;
  uname text;
  nm text;
  pw integer;
  previous text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  inserted_identity text;
  attempts integer:=0;
begin
  if p_user is null or p_request is null then raise exception 'A player and reward request are required'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));

  loop
    select * into candidate
      from public.bf_mythic_triple_fusion_candidates()
      order by random()
      limit 1;
    if not found then return null; end if;

    key:=candidate.discovery_identity;
    perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||key,0));
    exit when not exists(
      select 1 from public.bf_discoveries d where d.kind='fusion' and d.identity=key
    );
    attempts:=attempts+1;
    if attempts>=25 then return null; end if;
  end loop;

  select * into air from public.bf_animal_catalog where id=candidate.air_id;
  select * into earth from public.bf_animal_catalog where id=candidate.earth_id;
  select * into water from public.bf_animal_catalog where id=candidate.water_id;
  if air.id is null or earth.id is null or water.id is null then return null; end if;

  ingredients:=jsonb_build_array(
    jsonb_build_object('identity','animal:'||air.id,'name',air.name,'element',air.element,'rarity',air.rarity,'power',air.power),
    jsonb_build_object('identity','animal:'||earth.id,'name',earth.name,'element',earth.element,'rarity',earth.rarity,'power',earth.power),
    jsonb_build_object('identity','animal:'||water.id,'name',water.name,'element',water.element,'rarity',water.rarity,'power',water.power)
  );
  select username into uname from public.profiles where id=p_user;
  nm:='Mythic Triad · '||substring(p_request::text,1,8);
  pw:=public.bf_random_int(11);

  insert into public.bf_discoveries(
    kind,identity,name,element,secondary_element,power,rarity,recipe,founder_id,founder_username,discovered_at
  )
  values('fusion',key,nm,'Air','Earth',pw,'mythical',jsonb_build_object('ingredients',ingredients),p_user,uname,clock_timestamp())
  on conflict on constraint bf_discoveries_kind_identity_key do nothing
  returning identity into inserted_identity;
  if inserted_identity is null then return null; end if;

  perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(
    owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,description,
    recipe,discovery_identity,shared_name,shared_image_path
  )
  values(
    p_user,nm,'Air','Earth','Water',pw,'Fusion','mythical',
    'A triple-element Mythic fusion earned as a reward.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients',ingredients,'reward','mythic_triad'),
    key,
    (select name from public.bf_shared_defaults where identity=key),
    (select image_path from public.bf_shared_defaults where identity=key)
  ) returning * into c;
  perform set_config('bf.rank_reward_grant',previous,true);
  return c;
end $$;

create or replace function public.bf_bible_open_crate(p_user uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  s public.bf_bible_progress;
  r jsonb;
  pick integer;
  c public.cards;
begin
  if p_user is null or p_request is null then raise exception 'Sign in to open your crate'; end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into s from public.bf_bible_progress where user_id=p_user for update;
  select receipt into r from public.bf_blessed_openings where user_id=p_user and request_id=p_request;
  if r is not null then return r; end if;
  if s.user_id is null or s.sealed_crates<1 then raise exception 'Earn a Blessed Crate by claiming six reading rewards'; end if;

  pick:=coalesce(s.pending_outcome,public.bf_random_int(3));
  if pick=0 then
    c:=public.bf_blessed_fusion(p_user,p_request);
    if c.id is null then
      update public.bf_bible_progress set pending_outcome=0 where user_id=p_user;
      return jsonb_build_object(
        'request_id',p_request,'outcome','unavailable','sealed_crates',s.sealed_crates,
        'message','No undiscovered three-Mythic recipe is available right now. Your crate and selected fusion reward are reserved; retry after more eligible Mythic animals or recipes are added.'
      );
    end if;
    r:=jsonb_build_object('outcome','triple_fusion','card',to_jsonb(c));
  elsif pick=1 then
    perform public.bf_credit_coins(p_user,'blessed-crate:'||p_request,'bible',1500,'{"reward":"blessed_crate"}');
    r:=jsonb_build_object('outcome','coins','coins',1500);
  else
    insert into public.bf_ranked_inventory(user_id) values(p_user) on conflict do nothing;
    update public.bf_ranked_inventory set variant_tokens=variant_tokens+1 where user_id=p_user;
    r:=jsonb_build_object('outcome','variant_token');
  end if;

  update public.bf_bible_progress
    set sealed_crates=sealed_crates-1,pending_outcome=null
    where user_id=p_user returning * into s;
  r:=r||jsonb_build_object('request_id',p_request,'sealed_crates',s.sealed_crates);
  insert into public.bf_blessed_openings(user_id,request_id,receipt) values(p_user,p_request,r);
  return r;
end $$;

-- The Supporter entitlement table is introduced in migration 134. Keep the
-- reward tied to the verified Whop order so retries cannot issue another card.
create or replace function public.bf_supporter_grant_whop(p_uid uuid,p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  o public.bf_store_orders;
  entitlement public.bf_supporter_entitlements%rowtype;
  active_until timestamptz;
  starts_at timestamptz;
  expiry timestamptz;
  c public.cards;
  fusion_receipt jsonb;
  v_cosmetic_key text;
  v_cosmetic_name text;
  cosmetic_already_owned boolean;
  cosmetic_receipt jsonb;
  username_effect_key text;
  username_effect_name text;
  username_effect_until timestamptz;
  username_effect_receipt jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
  if p_uid is null or p_order_id is null then raise exception 'Verified user and payment reference are required'; end if;
  select * into o from public.bf_store_orders
    where id=p_order_id and user_id=p_uid and sku='supporter-30' and status='fulfilled'
    for update;
  if not found then raise exception 'A fulfilled, verified Supporter Pack order is required'; end if;

  select * into entitlement from public.bf_supporter_entitlements
    where source='whop' and source_order_id=p_order_id;
  if found and entitlement.user_id<>p_uid then raise exception 'Payment reference belongs to another account'; end if;
  if not found then
    perform pg_advisory_xact_lock(hashtextextended('supporter-admin:'||p_uid::text,0));
    select max(expires_at) into active_until from public.bf_supporter_entitlements
      where user_id=p_uid and expires_at>clock_timestamp();
    starts_at:=greatest(clock_timestamp(),coalesce(active_until,clock_timestamp()));
    expiry:=starts_at+interval '30 days';
    insert into public.bf_supporter_entitlements(user_id,source,source_order_id,granted_at,expires_at)
      values(p_uid,'whop',p_order_id,clock_timestamp(),expiry)
      on conflict(source_order_id) do nothing;
    select * into entitlement from public.bf_supporter_entitlements
      where source='whop' and source_order_id=p_order_id;
    if entitlement.user_id<>p_uid then raise exception 'Payment reference belongs to another account'; end if;
  end if;

  if o.result ? 'supporter_fusion'
      and o.result ? 'supporter_avatar_cosmetic'
      and o.result ? 'supporter_username_effect' then
    return jsonb_build_object(
      'expires_at',entitlement.expires_at,
      'fusion_card',o.result->'supporter_fusion',
      'avatar_cosmetic',o.result->'supporter_avatar_cosmetic',
      'username_effect',o.result->'supporter_username_effect',
      'already_applied',true
    );
  end if;

  c:=public.bf_blessed_fusion(p_uid,p_order_id);
  if c.id is null then
    raise exception 'No undiscovered three-Mythic recipe is available for this Supporter Pack';
  end if;
  fusion_receipt:=jsonb_build_object(
    'id',c.id,'name',c.name,'element',c.element,'secondary_element',c.secondary_element,
    'tertiary_element',c.tertiary_element,'power',c.power,'rarity',c.rarity
  );
  select catalog.cosmetic_key,catalog.display_name
    into v_cosmetic_key,v_cosmetic_name
  from public.bf_avatar_cosmetic_catalog catalog
  where catalog.cosmetic_type='border'
    and catalog.cosmetic_key=any(array[
      'aurora','nebula','galaxy','solar-flare','rainbow-prism','candy-swirl',
      'neon-arcade','electric-reef','dragonfire','lava-flow','ocean-current',
      'arctic-aurora','rainbow-petal','silver-moon','opal-shimmer','hologram',
      'comet-trail','meteor-shower','thundercloud','jellyfish-glow',
      'bioluminescence','crystal-cave','carnival','confetti','spirit-flame'
    ])
    and not exists(
      select 1 from public.bf_avatar_cosmetics owned
      where owned.user_id=p_uid and owned.cosmetic_type='border'
        and owned.cosmetic_key=catalog.cosmetic_key
    )
  order by md5(p_order_id::text||':'||catalog.cosmetic_key)
  limit 1;
  if v_cosmetic_key is null then
    select catalog.cosmetic_key,catalog.display_name
      into v_cosmetic_key,v_cosmetic_name
    from public.bf_avatar_cosmetic_catalog catalog
    where catalog.cosmetic_type='border'
      and catalog.cosmetic_key=any(array[
        'aurora','nebula','galaxy','solar-flare','rainbow-prism','candy-swirl',
        'neon-arcade','electric-reef','dragonfire','lava-flow','ocean-current',
        'arctic-aurora','rainbow-petal','silver-moon','opal-shimmer','hologram',
        'comet-trail','meteor-shower','thundercloud','jellyfish-glow',
        'bioluminescence','crystal-cave','carnival','confetti','spirit-flame'
      ])
    order by md5(p_order_id::text||':'||catalog.cosmetic_key)
    limit 1;
  end if;
  if v_cosmetic_key is null then
    raise exception 'No animated avatar cosmetic is available for this Supporter Pack';
  end if;
  cosmetic_already_owned:=exists(
    select 1 from public.bf_avatar_cosmetics owned
    where owned.user_id=p_uid and owned.cosmetic_type='border'
      and owned.cosmetic_key=v_cosmetic_key
  );
  insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source,source_level,source_adjustment)
  values(p_uid,'border',v_cosmetic_key,'legacy',null,null)
  on conflict do nothing;
  cosmetic_receipt:=jsonb_build_object(
    'type','border','key',v_cosmetic_key,'name',v_cosmetic_name,
    'animated',true,'already_owned',cosmetic_already_owned
  );
  select effect.key,effect.name
    into username_effect_key,username_effect_name
  from public.bf_ranked_effects effect
  order by md5(p_order_id::text||':'||effect.key)
  limit 1;
  if username_effect_key is null then
    raise exception 'No animated username effect is available for this Supporter Pack';
  end if;
  select greatest(
    coalesce(profile.temporary_username_effect_until,clock_timestamp()),
    entitlement.expires_at
  ) into username_effect_until
  from public.profiles profile
  where profile.id=p_uid
  for update;
  if username_effect_until is null then
    raise exception 'Supporter profile is unavailable';
  end if;
  update public.profiles
    set temporary_username_effect=username_effect_key,
        temporary_username_effect_until=username_effect_until
    where id=p_uid;
  username_effect_receipt:=jsonb_build_object(
    'key',username_effect_key,'name',username_effect_name,
    'expires_at',username_effect_until
  );
  update public.bf_store_orders
    set result=(coalesce(result,'{}'::jsonb)-'supporter_fusion_pending')
      ||jsonb_build_object(
        'supporter_fusion',fusion_receipt,
        'supporter_avatar_cosmetic',cosmetic_receipt,
        'supporter_username_effect',username_effect_receipt
      )
    where id=p_order_id;
  return jsonb_build_object(
    'expires_at',entitlement.expires_at,'fusion_card',fusion_receipt,
    'avatar_cosmetic',cosmetic_receipt,'username_effect',username_effect_receipt,
    'already_applied',false
  );
end $$;
revoke all on function public.bf_supporter_grant_whop(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_supporter_grant_whop(uuid,uuid) to service_role;

-- Add the Supporter SKU to the server-owned price and fulfillment whitelist
-- while retaining the current order/payment checks and all other branches.
do $patch_store$
declare
  definition text;
  anchor text;
  replacement text;
begin
  select pg_get_functiondef('public.bf_store_server(text,jsonb)'::regprocedure) into definition;

  anchor:='   when ''daily-spin-paid'' then base_price:=100;';
  if position('when ''supporter-30'' then base_price:=500;' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store SKU price anchor was not found'; end if;
    definition:=replace(definition,anchor,
      '   when ''supporter-30'' then base_price:=500;'||chr(10)||anchor);
  end if;

  anchor:='  insert into public.bf_store_orders(user_id,request_id,sku,quantity,price_cents,plan_id,buyer_eligibility_confirmed_at)';
  if position('bf_triple_mythic_fusion_available() then raise exception' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store order creation anchor was not found'; end if;
    definition:=replace(definition,anchor,
      '  if p_data->>''sku''=''supporter-30'' and not public.bf_triple_mythic_fusion_available() then'||chr(10)||
      '   raise exception ''No undiscovered triple-Mythic fusion is currently available'';'||chr(10)||
      '  end if;'||chr(10)||anchor);
  end if;

  anchor:='   o.result:=jsonb_build_object(''daily_spin_rewards'',spin_rewards,''paid_spin_count'',spin_count);'||chr(10)||'  else';
  replacement:='   o.result:=jsonb_build_object(''daily_spin_rewards'',spin_rewards,''paid_spin_count'',spin_count);'||chr(10)||
    '  elsif o.sku=''supporter-30'' then'||chr(10)||
    '   o.result:=jsonb_build_object(''supporter_fusion_pending'',true);'||chr(10)||
    '  else';
  if position('elsif o.sku=''supporter-30'' then' in definition)=0 then
    if position(anchor in definition)=0 then raise exception 'Store fulfillment anchor was not found'; end if;
    definition:=replace(definition,anchor,replacement);
  end if;

  execute definition;
end $patch_store$;

revoke all on function public.bf_bible_open_crate(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_open_crate(uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
