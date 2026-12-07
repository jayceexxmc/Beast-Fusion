begin;

-- Complete the Supporter Pack fulfillment after the triple-Mythic fusion:
-- one animated avatar border and one temporary animated username effect.
create or replace function public.bf_guard_temporary_username_effect()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if (new.temporary_username_effect,new.temporary_username_effect_until)
       is distinct from (old.temporary_username_effect,old.temporary_username_effect_until)
     and not public.bf_is_admin()
     and coalesce(auth.role(),'')<>'service_role' then
    raise exception 'Only an administrator or verified store service can grant a temporary username effect';
  end if;
  return new;
end $$;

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

notify pgrst,'reload schema';
commit;
