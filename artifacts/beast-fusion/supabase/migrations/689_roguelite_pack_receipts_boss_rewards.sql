begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_award_boss_pack(p_run uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  r public.bf_complex_roguelite_runs;
  selected_pack jsonb;
  pack_kind text;
  pack_id text;
  pack_name text;
  element_filter text;
  ability_filter text;
  draw_rarity text;
  rarity_roll double precision;
  requires_mythic boolean;
  catalog_id uuid;
  granted_id uuid;
  selected_card public.cards;
  reward_cards jsonb:='[]'::jsonb;
  counter integer;
begin
  select * into r
  from public.bf_complex_roguelite_runs
  where id=p_run
  for update;
  if not found then return null; end if;

  select value into selected_pack
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) value
  where value->>'kind' in ('pack','ability_pack','ability_mythic_pack')
  order by gen_random_uuid()
  limit 1;

  if selected_pack is null then
    selected_pack:=jsonb_build_object(
      'id','wild_pack','name','Wild Pack','kind','pack','visual_id','wild_pack'
    );
  end if;
  pack_kind:=selected_pack->>'kind';
  pack_id:=selected_pack->>'id';
  pack_name:=coalesce(selected_pack->>'name','Wild Pack');
  element_filter:=case pack_id when 'air_pack' then 'Air' when 'earth_pack' then 'Earth'
    when 'water_pack' then 'Water' else null end;
  ability_filter:=selected_pack->>'ability_id';
  requires_mythic:=pack_id='mythic_pack' or pack_kind='ability_mythic_pack';

  if requires_mythic and not exists(
    select 1
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where catalog.complex_ability_id is not null
      and a.rarity='mythical'
      and (ability_filter is null or catalog.complex_ability_id=ability_filter)
      and (element_filter is null or a.element=element_filter)
      and public.bf_roguelite_card_has_art(a.id)
      and not coalesce(sd.exclusive,false)
  ) then
    selected_pack:=jsonb_build_object(
      'id','wild_pack','name','Wild Pack','kind','pack','visual_id','wild_pack'
    );
    pack_kind:='pack';
    pack_id:='wild_pack';
    pack_name:='Wild Pack';
    element_filter:=null;
    ability_filter:=null;
    requires_mythic:=false;
  end if;

  for counter in 1..3 loop
    if requires_mythic and counter=1 then
      draw_rarity:='mythical';
    else
      rarity_roll:=random();
      draw_rarity:=case
        when rarity_roll<0.05 then 'mythical'
        when rarity_roll<0.15 then 'legendary'
        else null
      end;
    end if;

    if pack_id='fusion_pack' then
      granted_id:=public.bf_roguelite_grant_shared_fusion(r.user_id,draw_rarity);
      if granted_id is null and draw_rarity is not null then
        granted_id:=public.bf_roguelite_grant_shared_fusion(r.user_id,null);
      end if;
      if granted_id is null then exit; end if;
      update public.bf_complex_roguelite_runs
        set obtained_card_ids=array_append(obtained_card_ids,granted_id)
        where id=r.id;
      select * into selected_card from public.cards where id=granted_id;
      reward_cards:=reward_cards||jsonb_build_array(
        public.bf_roguelite_card_json(selected_card,'{}'::jsonb,1)
      );
      continue;
    end if;

    select a.id into catalog_id
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where catalog.complex_ability_id is not null
      and (ability_filter is null or catalog.complex_ability_id=ability_filter)
      and (element_filter is null or a.element=element_filter)
      and (draw_rarity is null or a.rarity=draw_rarity)
      and public.bf_roguelite_card_has_art(a.id)
      and not coalesce(sd.exclusive,false)
    order by gen_random_uuid()
    limit 1;

    if catalog_id is null and draw_rarity is not null then
      select a.id into catalog_id
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null
        and (ability_filter is null or catalog.complex_ability_id=ability_filter)
        and (element_filter is null or a.element=element_filter)
        and public.bf_roguelite_card_has_art(a.id)
        and not coalesce(sd.exclusive,false)
      order by gen_random_uuid()
      limit 1;
    end if;
    if catalog_id is null and requires_mythic and counter=1 then
      selected_pack:=jsonb_build_object(
        'id','wild_pack','name','Wild Pack','kind','pack','visual_id','wild_pack'
      );
      pack_kind:='pack';
      pack_id:='wild_pack';
      pack_name:='Wild Pack';
      element_filter:=null;
      ability_filter:=null;
      requires_mythic:=false;
      draw_rarity:=null;
      select a.id into catalog_id
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null
        and public.bf_roguelite_card_has_art(a.id)
        and not coalesce(sd.exclusive,false)
      order by gen_random_uuid()
      limit 1;
    end if;
    if catalog_id is null then exit; end if;

    granted_id:=public.bf_roguelite_grant_card(r.user_id,catalog_id);
    update public.bf_complex_roguelite_runs
      set obtained_card_ids=array_append(obtained_card_ids,granted_id)
      where id=r.id;
    select * into selected_card from public.cards where id=granted_id;
    reward_cards:=reward_cards||jsonb_build_array(
      public.bf_roguelite_card_json(selected_card,'{}'::jsonb,1)
    );
    catalog_id:=null;
  end loop;

  if jsonb_array_length(reward_cards)=0 then return null; end if;
  return jsonb_build_object(
    'name',pack_name,
    'kind',pack_kind,
    'visual_id',coalesce(selected_pack->>'visual_id','wild_pack'),
    'cards',reward_cards
  );
end
$function$;

revoke all on function public.bf_roguelite_award_boss_pack(uuid) from public,anon,authenticated;

do $pack_purchase_receipts$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if v_definition is null then raise exception 'The Roguelite action function was not found.'; end if;
  if strpos(v_definition,'''pack_item'',jsonb_build_object(')=0 then
    if strpos(v_definition,'draft_pack jsonb')=0 or strpos(v_definition,'selected_card public.cards')=0 then
      raise exception 'The Roguelite action no longer has its safe pack-receipt variables.';
    end if;
    v_old:=$old$select jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')$old$;
    v_new:=$new$if p_action='buy_shop_item' and item->>'kind' in ('pack','ability_pack','ability_mythic_pack')
    and jsonb_array_length(draft_pack)=0 then
    with current_run as (
      select obtained_card_ids,card_modifiers from public.bf_complex_roguelite_runs where id=r.id
    ), previous_copies as (
      select card_id,count(*)::integer copy_count
      from unnest(r.obtained_card_ids) prior(card_id)
      group by card_id
    ), current_copies as (
      select card_id,count(*)::integer copy_count
      from current_run cross join lateral unnest(current_run.obtained_card_ids) now_owned(card_id)
      group by card_id
    ), additions as (
      select now_owned.card_id,copy_number
      from current_copies now_owned
      left join previous_copies prior using(card_id)
      cross join lateral generate_series(1,now_owned.copy_count-coalesce(prior.copy_count,0)) copy_number
      where now_owned.copy_count>coalesce(prior.copy_count,0)
    )
    select coalesce(jsonb_agg(
      public.bf_roguelite_card_json(
        owned,coalesce(current_run.card_modifiers->additions.card_id::text,'{}'::jsonb),1
      ) order by additions.card_id,additions.copy_number
    ),'[]'::jsonb)
    into draft_pack
    from additions
    join public.cards owned on owned.id=additions.card_id and owned.owner_id=uid
    cross join current_run;
  end if;
  select jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely recover newly purchased Roguelite pack cards.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$then jsonb_build_object('draft_pack',draft_pack) else '{}'::jsonb end$old$;
    v_new:=$new$then jsonb_build_object('draft_pack',draft_pack)
      || case when p_action='buy_shop_item' and item->>'kind' in ('draft_pack','pack','ability_pack','ability_mythic_pack')
        then jsonb_build_object('pack_item',jsonb_build_object(
          'id',item->>'id','name',item->>'name','kind',item->>'kind',
          'visual_id',item->>'visual_id','cost',item->>'cost'
        ))
        else '{}'::jsonb end
      else '{}'::jsonb end$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely attach pack details to the purchase receipt.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$pack_purchase_receipts$;

create or replace function public.bf_roguelite_latest_pack_receipt()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  uid uuid:=auth.uid();
  active_run_id uuid;
  result jsonb;
begin
  if uid is null then raise exception 'Sign in to view saved Roguelite packs.'; end if;
  select id into active_run_id
  from public.bf_complex_roguelite_runs
  where user_id=uid and status in ('active','awaiting_life')
  order by created_at desc
  limit 1;
  if active_run_id is null then return null; end if;

  select jsonb_build_object(
    'request_id',saved.request_id,
    'created_at',saved.created_at,
    'pack_item',saved.response->'pack_item',
    'draft_pack',(
      select jsonb_agg(
        item.card_json||jsonb_build_object(
          'is_golden',coalesce(owned.is_golden,false),
          'is_monochrome',coalesce(owned.is_monochrome,false)
        ) order by item.ordinality
      )
      from jsonb_array_elements(saved.response->'draft_pack') with ordinality as item(card_json,ordinality)
      left join public.cards owned
        on owned.id=(item.card_json->>'id')::uuid
       and owned.owner_id=uid
    )
  ) into result
  from public.bf_complex_roguelite_requests saved
  where saved.user_id=uid
    and saved.response->'run'->>'id'=active_run_id::text
    and saved.response->'pack_item' is not null
    and case when jsonb_typeof(saved.response->'draft_pack')='array'
      then jsonb_array_length(saved.response->'draft_pack') in (3,16)
      else false end
    and exists(
      select 1
      from jsonb_array_elements(saved.response->'run'->'shop') offer
      where offer->>'id'=saved.response->'pack_item'->>'id'
        and coalesce((offer->>'purchased')::boolean,false)
    )
  order by saved.created_at desc
  limit 1;
  return result;
end
$function$;

revoke all on function public.bf_roguelite_latest_pack_receipt() from public,anon;
grant execute on function public.bf_roguelite_latest_pack_receipt() to authenticated;

do $trophy_event_receipts$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure);
  if v_definition is null then raise exception 'The Roguelite event function was not found.'; end if;
  if strpos(v_definition,'trophy_reward')=0 then
    v_old:=$old$v_event_payload jsonb; reward_text text; item_id uuid; item_name text; cosmetic_key text; award integer;$old$;
    v_new:=$new$v_event_payload jsonb; reward_text text; item_id uuid; item_name text; cosmetic_key text;
  trophy_image_path text; award integer;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add the trophy-art event variable safely.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$select c.id,c.name into item_id,item_name from public.bf_trophy_catalog c$old$;
    v_new:=$new$select c.id,c.name,c.image_path into item_id,item_name,trophy_image_path from public.bf_trophy_catalog c$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add trophy artwork to the Roguelite event reward.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$  update public.bf_complex_roguelite_battles set event_id=selected.event_id,$old$;
    v_new:=$new$  if selected.event_id='trophy' and item_id is not null then
    v_event_payload:=v_event_payload||jsonb_build_object('trophy_reward',jsonb_build_object(
      'id',item_id,'name',item_name,'image_path',trophy_image_path
    ));
  end if;
  update public.bf_complex_roguelite_battles set event_id=selected.event_id,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not attach the trophy reward to its saved event receipt.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$trophy_event_receipts$;

do $boss_pack_settlement$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  if v_definition is null then raise exception 'The Roguelite settlement function was not found.'; end if;
  if strpos(v_definition,'public.bf_roguelite_award_boss_pack(r.id)')=0 then
    v_old:=$old$v_veteran_card_reward jsonb; v_relic_reward jsonb;$old$;
    v_new:=$new$v_veteran_card_reward jsonb; v_relic_reward jsonb; v_boss_pack_reward jsonb;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add a Boss pack settlement receipt variable.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$if v_veteran_card_reward is not null then summary:=summary||' Veteran''s Experience added a card.'; end if;$old$;
    v_new:=$new$if v_veteran_card_reward is not null then summary:=summary||' Veteran''s Experience added a card.'; end if;
    if b.boss then
      v_boss_pack_reward:=public.bf_roguelite_award_boss_pack(r.id);
      if v_boss_pack_reward is not null then
        summary:=summary||' Boss pack: '||(v_boss_pack_reward->>'name')||' opened.';
      end if;
    end if;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add the Boss pack to its one-time settlement.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$'card_rewards',(case when v_win_card_reward is null then '[]'::jsonb else jsonb_build_array(v_win_card_reward) end)
      ||(case when v_veteran_card_reward is null then '[]'::jsonb else jsonb_build_array(v_veteran_card_reward) end)
  ),updated_at=clock_timestamp() where id=r.id;$old$;
    v_new:=$new$'card_rewards',(case when v_win_card_reward is null then '[]'::jsonb else jsonb_build_array(v_win_card_reward) end)
      ||(case when v_veteran_card_reward is null then '[]'::jsonb else jsonb_build_array(v_veteran_card_reward) end),
    'pack_reward',v_boss_pack_reward
  ),updated_at=clock_timestamp() where id=r.id;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not include the Boss pack cards in the saved run summary.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$boss_pack_settlement$;

do $roguelite_opening_without_deadline$
declare
  v_definition text;
  v_old text:=$old$reveal_deadline_at = clock_timestamp() + case
        when roguelite_run_id is not null then interval '5 minutes'
        else interval '60 seconds'
      end,$old$;
  v_new text:=$new$reveal_deadline_at = case
        when roguelite_run_id is not null then 'infinity'::timestamptz
        else clock_timestamp() + interval '60 seconds'
      end,$new$;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_complex_match_start(uuid,uuid,jsonb)'::regprocedure);
  if v_definition is null then raise exception 'The Complex Mode match start function was not found.'; end if;
  if strpos(v_definition,'''infinity''::timestamptz')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely remove the Roguelite opening countdown.'; end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$roguelite_opening_without_deadline$;

notify pgrst,'reload schema';
commit;
