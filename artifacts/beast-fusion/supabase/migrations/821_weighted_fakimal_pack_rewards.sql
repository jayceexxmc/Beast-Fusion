begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

alter table public.bf_fakimal_pack_purchases
  add column if not exists reward jsonb;

create or replace function public.bf_fakimal_pack_reward_kind(p_currency text,p_roll integer)
returns text
language plpgsql
immutable
set search_path=public,pg_temp
as $$
begin
  if p_currency='rp' then return 'fakimal'; end if;
  if p_currency not in ('coins','medals','gems','free')
    or p_roll is null or p_roll not between 0 and 99 then
    raise exception 'Invalid Fakimal pack reward roll';
  end if;
  if p_roll<10 then return 'fakimal'; end if;
  if p_roll<35 then return 'variant'; end if;
  if p_roll<60 then return 'animal'; end if;
  return 'xp_cosmetic';
end
$$;
revoke all on function public.bf_fakimal_pack_reward_kind(text,integer)
  from public,anon,authenticated;

create or replace function public.bf_fakimal_pack_award_alternative(
  p_user uuid,p_request uuid,p_kind text
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_variant record;
  v_animal record;
  v_card public.cards;
  v_card_json jsonb;
  v_cosmetic public.bf_cosmetic_catalog;
  v_cosmetic_item public.bf_cosmetic_items;
  v_kind text:=p_kind;
  v_new_total integer;
begin
  if p_user is null or p_request is null or p_kind not in ('variant','animal','xp_cosmetic') then
    raise exception 'Invalid Fakimal pack reward';
  end if;

  if v_kind='variant' then
    for v_variant in
      select variant.id
      from public.bf_crate_variant_pool pool
      join public.bf_card_variants variant on variant.id=pool.id
      where not variant.exclusive
        and variant.raid_event_id is null
        and variant.room_raid_template_id is null
        and not variant.ranked_prize
        and not exists(
          select 1 from public.bf_variant_ownership owned
          where owned.user_id=p_user and owned.variant_id=variant.id
        )
      order by random()
    loop
      insert into public.bf_variant_ownership(user_id,variant_id)
      values(p_user,v_variant.id) on conflict do nothing;
      if found then
        update public.bf_card_variants
        set founder_id=coalesce(founder_id,p_user),
            founder_username=coalesce(founder_username,
              (select profile.username from public.profiles profile where profile.id=p_user)),
            discovered_at=coalesce(discovered_at,clock_timestamp())
        where id=v_variant.id;
        return jsonb_build_object(
          'kind','variant',
          'variant',public.bf_variant_info(v_variant.id)
        );
      end if;
    end loop;
    v_kind:='xp_cosmetic';
  end if;

  if v_kind='animal' then
    for v_animal in
      select animal.id,animal.name,animal.element,animal.power,animal.rarity,
        animal.species,animal.art_seed,animal.scientific_name,
        coalesce(shared.name,animal.name) as shared_name,
        shared.image_path as shared_image_path
      from public.bf_crate_animal_pool animal
      left join public.bf_shared_defaults shared
        on shared.identity='animal:'||animal.id::text
      where animal.rarity in ('rare','epic','legendary','mythical')
        and not exists(
          select 1 from public.cards owned
          where owned.owner_id=p_user
            and owned.source_catalog_id=animal.id
            and owned.copies>0
        )
      order by random()
    loop
      select * into v_card
      from public.cards owned
      where owned.owner_id=p_user
        and owned.source_catalog_id=v_animal.id
        and not owned.is_golden
        and not owned.is_monochrome
        and owned.standalone_variant_id is null
      for update;

      if found then
        if v_card.copies=0 then
          update public.cards set copies=1
          where id=v_card.id returning * into v_card;
        else
          continue;
        end if;
      else
        insert into public.cards(
          owner_id,name,element,power,category,rarity,source_catalog_id,
          species,art_seed,description
        ) values (
          p_user,v_animal.name,v_animal.element,v_animal.power,'Animal',v_animal.rarity,
          v_animal.id,v_animal.species,v_animal.art_seed,
          'A random unowned Rare-or-better animal from a Fakimal pack.'
        )
        on conflict (owner_id,source_catalog_id,is_golden,is_monochrome)
          where source_catalog_id is not null
          do nothing
        returning * into v_card;
        if not found then continue; end if;
      end if;

      v_card_json:=to_jsonb(v_card)||jsonb_build_object(
        'shared_name',v_animal.shared_name,
        'shared_image_path',v_animal.shared_image_path
      );
      return jsonb_build_object('kind','animal','card',v_card_json);
    end loop;
    v_kind:='xp_cosmetic';
  end if;

  if v_kind<>'xp_cosmetic' then
    raise exception 'Unsupported Fakimal pack reward';
  end if;

  select * into v_cosmetic
  from public.bf_cosmetic_catalog cosmetic
  where not cosmetic.exclusive
    and cosmetic.key not in ('outline-black','outline-white')
  order by random()
  limit 1;
  if not found then
    raise exception 'No eligible random cosmetic is available. Your purchase was not charged.';
  end if;

  update public.profiles
  set total_xp=total_xp+500,
      level=public.level_for_xp(total_xp+500)
  where id=p_user
  returning total_xp into v_new_total;
  if not found then raise exception 'The account XP reward could not be saved.'; end if;

  insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration)
  values(p_user,v_cosmetic.key,v_cosmetic.kind,p_request)
  returning * into v_cosmetic_item;

  return jsonb_build_object(
    'kind','xp_cosmetic',
    'account_xp',500,
    'cosmetic',jsonb_build_object(
      'id',v_cosmetic_item.id,
      'key',v_cosmetic.key,
      'kind',v_cosmetic.kind,
      'name',v_cosmetic.name,
      'symbol',v_cosmetic.symbol
    )
  );
end
$$;
revoke all on function public.bf_fakimal_pack_award_alternative(uuid,uuid,text)
  from public,anon,authenticated;

do $patch_fakimal_weighted_rewards$
declare
  definition text;
  original text;
  old text;
  replacement text;
  occurrences integer;
begin
  definition:=pg_get_functiondef('public.bf_buy_fakimal_pack(uuid,text)'::regprocedure);
  if position('fakimal_weighted_rewards_821' in definition)>0 then return; end if;
  original:=definition;

  old:='  v_jackpot boolean:=false; v_card_json jsonb; v_choice jsonb;';
  replacement:='  v_jackpot boolean:=false; v_card_json jsonb; v_choice jsonb;
  v_reward_kind text; v_reward jsonb;';
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then raise exception 'Could not prepare Fakimal pack reward variables'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  if current_setting('bf.catalog_oracle_enabled',true)='true' then
    v_choice:=public.bf_catalog_oracle_choice('fakimal',v_uid,'{"rarity":"ordinary"}');$old$;
  replacement:=$new$  -- fakimal_weighted_rewards_821: only the 500 RP progression claim guarantees a Fakimal.
  if p_currency='rp' then
    v_reward_kind:='fakimal';
  else
    v_reward_kind:=public.bf_fakimal_pack_reward_kind(p_currency,public.bf_random_int(100));
  end if;
  if v_reward_kind='fakimal' then
    if current_setting('bf.catalog_oracle_enabled',true)='true' then
    v_choice:=public.bf_catalog_oracle_choice('fakimal',v_uid,'{"rarity":"ordinary"}');$new$;
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then raise exception 'Could not add the weighted Fakimal outcome selection'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  end if;

  v_cost:=case p_currency$old$;
  replacement:=$new$  end if;
  end if;

  v_cost:=case p_currency$new$;
  if position(old in definition)=0 then
    raise exception 'Could not close the conditional Fakimal catalog selection';
  end if;
  definition:=replace(definition,old,replacement);

  old:='  if public.bf_random_int(v_denominator)<7 then';
  replacement:='  if v_reward_kind=''fakimal'' then
  if public.bf_random_int(v_denominator)<7 then';
  if position(old in definition)=0 then raise exception 'Could not scope 1/1 odds to Fakimal rewards'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  end if;
  select * into v_card from public.cards
$old$;
  replacement:=$new$  end if;
  end if;
  if v_reward_kind='fakimal' then
  select * into v_card from public.cards
$new$;
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then raise exception 'Could not separate Fakimal and other reward grants'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$    returning * into v_card;
  end if;
  -- roguelite_fakimal_pack_roster_745: keep the current run's collected cards current.$old$;
  replacement:=$new$    returning * into v_card;
  end if;
  v_reward:=jsonb_build_object('kind','fakimal');
  else
    v_reward:=public.bf_fakimal_pack_award_alternative(v_uid,p_request,v_reward_kind);
    v_reward_kind:=v_reward->>'kind';
    if v_reward_kind='animal' then v_card_json:=v_reward->'card';
    else v_card_json:='{}'::jsonb; end if;
  end if;
  -- roguelite_fakimal_pack_roster_745: keep the current run's collected cards current.$new$;
  occurrences:=(length(definition)-length(replace(definition,old,'')))/length(old);
  if occurrences<>1 then raise exception 'Could not save the Fakimal reward variant'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  if v_run.id is not null then
    update public.bf_complex_roguelite_runs$old$;
  replacement:=$new$  if v_run.id is not null and v_reward_kind='fakimal' then
    update public.bf_complex_roguelite_runs$new$;
  if position(old in definition)=0 then raise exception 'Could not restrict the Rogue Run Fakimal roster update'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$jsonb_build_object('source','fakimal_pack','card_name',v_card.name,'card_id',v_card.id)$old$;
  replacement:=$new$jsonb_build_object('source','fakimal_pack','reward_kind',v_reward_kind,
      'card_name',v_card.name,'card_id',v_card.id)$new$;
  if position(old in definition)=0 then raise exception 'Could not update Fakimal pack coin receipt details'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  if v_jackpot then
    v_next:=7777;
    update public.bf_fakimal_pack_odds set denominator=v_next,updated_at=clock_timestamp() where user_id=v_uid;
  else
    perform public.bf_fakimal_reduce_odds(v_uid,'fakimal:'||p_request::text,
      case when p_currency='rp' then 100 else 50 end);
    select denominator into v_next from public.bf_fakimal_pack_odds where user_id=v_uid;
  end if;$old$;
  replacement:=$new$  if v_reward_kind='fakimal' then
    if v_jackpot then
      v_next:=7777;
      update public.bf_fakimal_pack_odds set denominator=v_next,updated_at=clock_timestamp() where user_id=v_uid;
    else
      perform public.bf_fakimal_reduce_odds(v_uid,'fakimal:'||p_request::text,
        case when p_currency='rp' then 100 else 50 end);
      select denominator into v_next from public.bf_fakimal_pack_odds where user_id=v_uid;
    end if;
  else
    v_next:=v_denominator;
  end if;$new$;
  if position(old in definition)=0 then raise exception 'Could not preserve Fakimal odds for alternate rewards'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  -- fakimal_finish_receipt_817: the AFTER trigger may route this copy to a finish row.
  v_finish_kind:=coalesce(current_setting('bf.crate_card_finish',true),'');$old$;
  replacement:=$new$  if v_reward_kind='fakimal' then
  -- fakimal_finish_receipt_817: the AFTER trigger may route this copy to a finish row.
  v_finish_kind:=coalesce(current_setting('bf.crate_card_finish',true),'');$new$;
  if position(old in definition)=0 then raise exception 'Could not preserve Fakimal finish receipts'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$  v_card_json:=to_jsonb(v_reward_card)||jsonb_build_object('shared_image_path',
    coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path));
  insert into public.bf_fakimal_pack_purchases(user_id,request_id,currency,cost,denominator,next_denominator,jackpot,card,numerator)$old$;
  replacement:=$new$  v_card_json:=to_jsonb(v_reward_card)||jsonb_build_object('shared_image_path',
    coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path));
  else
    v_card_json:=coalesce(v_card_json,'{}'::jsonb);
  end if;
  insert into public.bf_fakimal_pack_purchases(user_id,request_id,currency,cost,denominator,next_denominator,jackpot,card,numerator,reward)$new$;
  if position(old in definition)=0 then raise exception 'Could not persist the Fakimal reward receipt'; end if;
  definition:=replace(definition,old,replacement);

  old:=$old$values(v_uid,p_request,p_currency,v_cost,v_denominator,v_next,v_jackpot,v_card_json,7)$old$;
  replacement:=$new$values(v_uid,p_request,p_currency,v_cost,v_denominator,v_next,v_jackpot,v_card_json,7,v_reward)$new$;
  if position(old in definition)=0 then raise exception 'Could not attach the saved Fakimal reward details'; end if;
  definition:=replace(definition,old,replacement);

  if definition=original or position('fakimal_weighted_rewards_821' in definition)=0 then
    raise exception 'Weighted Fakimal pack rewards were not installed';
  end if;
  execute definition;
end
$patch_fakimal_weighted_rewards$;

do $assert_fakimal_reward_odds$
begin
  if public.bf_fakimal_pack_reward_kind('coins',0)<>'fakimal'
    or public.bf_fakimal_pack_reward_kind('coins',9)<>'fakimal'
    or public.bf_fakimal_pack_reward_kind('coins',10)<>'variant'
    or public.bf_fakimal_pack_reward_kind('coins',34)<>'variant'
    or public.bf_fakimal_pack_reward_kind('coins',35)<>'animal'
    or public.bf_fakimal_pack_reward_kind('coins',59)<>'animal'
    or public.bf_fakimal_pack_reward_kind('coins',60)<>'xp_cosmetic'
    or public.bf_fakimal_pack_reward_kind('coins',99)<>'xp_cosmetic'
    or public.bf_fakimal_pack_reward_kind('rp',99)<>'fakimal' then
    raise exception 'Fakimal pack reward outcomes do not match their configured probabilities';
  end if;
end
$assert_fakimal_reward_odds$;

notify pgrst,'reload schema';
commit;
