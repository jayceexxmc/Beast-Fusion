begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create index if not exists cards_owned_fakimal_catalog_idx
  on public.cards(owner_id,fakimal_catalog_id)
  where category='Fakimal' and copies>0 and fakimal_catalog_id is not null;

create or replace function public.bf_fakimal_shop_state()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then raise exception 'Sign in to view Fakimal packs.'; end if;
  return jsonb_build_object(
    'numerator',7,
    'denominator',coalesce((select denominator from public.bf_fakimal_pack_odds where user_id=v_uid),7777),
    'regular_available',(select count(*) from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)),
    -- fakimal_shop_unowned_count_845
    'unowned_regular_available',(select count(*) from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
        and not exists(select 1 from public.cards owned
          where owned.owner_id=v_uid and owned.fakimal_catalog_id=f.id
            and owned.category='Fakimal' and owned.copies>0)),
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
    'prices',jsonb_build_object('coins',2500,'medals',1000,'gems',200,'rp',0),
    'roguelite_progress',jsonb_build_object(
      'total_rp_earned',coalesce((select total_rp_earned from public.bf_fakimal_rogue_progress where user_id=v_uid),0),
      'rp_toward_pack',coalesce((select rp_toward_pack from public.bf_fakimal_rogue_progress where user_id=v_uid),0),
      'packs_ready',coalesce((select packs_ready from public.bf_fakimal_rogue_progress where user_id=v_uid),0)),
    'daily_free',(
      select jsonb_build_object(
        'available',coalesce(max(p.created_at)+interval '24 hours'<=clock_timestamp(),true),
        'ready_at',max(p.created_at)+interval '24 hours')
      from public.bf_fakimal_pack_purchases p where p.user_id=v_uid and p.currency='free'),
    'last_purchase',(select to_jsonb(p)-'user_id' from public.bf_fakimal_pack_purchases p
      where p.user_id=v_uid order by p.created_at desc,p.request_id desc limit 1)
  );
end
$$;

do $patch_guaranteed_unowned_fakimal$
declare
  definition text;
  original text;
  old text;
  replacement text;
  occurrences integer;
begin
  definition:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
  if position('fakimal_guaranteed_unowned_845' in definition)>0 then return; end if;
  original:=definition;

  old:='v_reward_kind text; v_reward jsonb;';
  replacement:='v_reward_kind text; v_reward jsonb;
  v_force_unowned_fakimal boolean:=false; v_fakimal_fallback boolean:=false;';
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then raise exception 'Could not prepare Fakimal pack ownership checks'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  else
    v_reward_kind:=public.bf_fakimal_pack_reward_kind(p_currency,public.bf_random_int(100));
  end if;
  if v_reward_kind='fakimal' then$old$;
  replacement:=$new$  else
    v_reward_kind:=public.bf_fakimal_pack_reward_kind(p_currency,public.bf_random_int(100));
  end if;
  -- fakimal_guaranteed_unowned_845
  if p_currency in ('coins','medals','gems','free') then
    select exists(
      select 1 from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
        and not exists(select 1 from public.cards owned
          where owned.owner_id=v_uid and owned.fakimal_catalog_id=f.id
            and owned.category='Fakimal' and owned.copies>0)
    ) into v_force_unowned_fakimal;
    if v_force_unowned_fakimal then
      v_reward_kind:='fakimal';
    elsif v_reward_kind='fakimal' then
      -- Keep eligible 1/1 rolls, but never award a duplicate ordinary Fakimal.
      v_fakimal_fallback:=true;
    end if;
  end if;
  if v_reward_kind='fakimal' then$new$;
  if position(old in definition)=0 then raise exception 'Could not add Fakimal ownership priority'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  if v_reward_kind='fakimal' then
    if current_setting('bf.catalog_oracle_enabled',true)='true' then$old$;
  replacement:=$new$  if v_reward_kind='fakimal' then
    if v_fakimal_fallback then
      null;
    elsif v_force_unowned_fakimal then
      select * into v_fakimal from public.bf_fakimal_catalog f
      where f.rarity<>'one_of_one' and f.complex_ability_id is not null
        and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
        and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id)
        and not exists(select 1 from public.cards owned
          where owned.owner_id=v_uid and owned.fakimal_catalog_id=f.id
            and owned.category='Fakimal' and owned.copies>0)
      order by random() limit 1 for update of f;
      if not found then
        raise exception 'A new eligible Fakimal was claimed before this pack opened. Your purchase was not charged.';
      end if;
    elsif current_setting('bf.catalog_oracle_enabled',true)='true' then$new$;
  if position(old in definition)=0 then raise exception 'Could not prioritize unowned Fakimal cards'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  end if;
  end if;
  if v_reward_kind='fakimal' then
  select * into v_card from public.cards$old$;
  replacement:=$new$  end if;
  end if;
  if v_fakimal_fallback and not v_jackpot then
    v_reward_kind:='xp_cosmetic';
  end if;
  if v_reward_kind='fakimal' then
  select * into v_card from public.cards$new$;
  if position(old in definition)=0 then raise exception 'Could not apply the exhausted Fakimal fallback'; end if;
  definition:=replace(definition,old,replacement);

  if definition=original or position('fakimal_guaranteed_unowned_845' in definition)=0 then
    raise exception 'Guaranteed unowned Fakimal rewards were not installed';
  end if;
  execute definition;
end
$patch_guaranteed_unowned_fakimal$;

notify pgrst,'reload schema';
commit;
