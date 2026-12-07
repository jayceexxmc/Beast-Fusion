begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

alter table public.bf_complex_roguelite_runs
  add column if not exists saved_pack_ids text[] not null default '{}';

create or replace function public.bf_roguelite_rotating_pack_offers(
  p_run uuid,
  p_bargain_discount integer,
  p_mythic_discount integer,
  p_ticket_discount integer
) returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
declare
  r public.bf_complex_roguelite_runs;
  result jsonb;
begin
  select * into r
  from public.bf_complex_roguelite_runs
  where id=p_run;
  if not found then raise exception 'The Roguelite run is no longer available.'; end if;

  with previous as (
    select offer,ordinal
    from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
      with ordinality as offers(offer,ordinal)
  ),
  pinned as (
    select jsonb_set(previous.offer,'{saved}','true'::jsonb,true) as offer,
      previous.ordinal
    from previous
    where previous.offer->>'kind'='pack'
      and previous.offer->>'id'=any(coalesce(r.saved_pack_ids,'{}'::text[]))
      and not coalesce((previous.offer->>'purchased')::boolean,false)
  ),
  templates(offer) as (
    values
      (jsonb_build_object('id','air_pack','name','Air Pack','description','3 random Air cards · 5% Mythic, 10% Legendary chance each','cost',20-p_bargain_discount-p_ticket_discount,'base_cost',20-p_bargain_discount,'ticket_discount',p_ticket_discount>0,'kind','pack','purchased',false)),
      (jsonb_build_object('id','earth_pack','name','Earth Pack','description','3 random Earth cards · 5% Mythic, 10% Legendary chance each','cost',20-p_bargain_discount-p_ticket_discount,'base_cost',20-p_bargain_discount,'ticket_discount',p_ticket_discount>0,'kind','pack','purchased',false)),
      (jsonb_build_object('id','water_pack','name','Water Pack','description','3 random Water cards · 5% Mythic, 10% Legendary chance each','cost',20-p_bargain_discount-p_ticket_discount,'base_cost',20-p_bargain_discount,'ticket_discount',p_ticket_discount>0,'kind','pack','purchased',false)),
      (jsonb_build_object('id','wild_pack','name','Wild Pack','description','3 random cards · 5% Mythic, 10% Legendary chance each','cost',20-p_bargain_discount-p_ticket_discount,'base_cost',20-p_bargain_discount,'ticket_discount',p_ticket_discount>0,'kind','pack','purchased',false)),
      (jsonb_build_object('id','mythic_pack','name','Mythic Pack','description','3 cards, including at least 1 guaranteed Mythic','cost',80-p_bargain_discount-p_mythic_discount-p_ticket_discount,'base_cost',80-p_bargain_discount-p_mythic_discount,'ticket_discount',p_ticket_discount>0,'kind','pack','purchased',false)),
      (jsonb_build_object('id','fusion_pack','name','Fusion Pack','description','3 random shared Fusion cards · 5% Mythic, 10% Legendary chance each','cost',125-p_bargain_discount-p_ticket_discount,'base_cost',125-p_bargain_discount,'ticket_discount',p_ticket_discount>0,'kind','pack','purchased',false))
  ),
  fresh as (
    select templates.offer
    from templates
    where not exists(
        select 1 from pinned
        where pinned.offer->>'id'=templates.offer->>'id'
      )
      and not (templates.offer->>'id'=any(coalesce(r.saved_pack_ids,'{}'::text[])))
      and not exists(
        select 1 from previous
        where previous.offer->>'kind'='pack'
          and previous.offer->>'id'=templates.offer->>'id'
          and not (previous.offer->>'id'=any(coalesce(r.saved_pack_ids,'{}'::text[])))
      )
    order by gen_random_uuid()
    limit greatest(0,3-(select count(*) from pinned))
  ),
  combined as (
    select pinned.offer,0 as group_order,pinned.ordinal as item_order from pinned
    union all
    select fresh.offer,1 as group_order,row_number() over() as item_order from fresh
  )
  select coalesce(jsonb_agg(offer order by group_order,item_order),'[]'::jsonb)
  into result
  from combined;

  return result;
end
$function$;

revoke all on function public.bf_roguelite_rotating_pack_offers(uuid,integer,integer,integer) from public,anon,authenticated;

do $shop_rotation_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_start integer;
  v_end integer;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure);
  if strpos(v_definition,'roguelite_pack_rotation_746')=0 then
    v_start:=strpos(v_definition,'  select coalesce(jsonb_agg(selected.pack_offer order by gen_random_uuid())');
    v_end:=strpos(v_definition,'  pack_items:=pack_items||(');
    if v_start=0 or v_end<=v_start then
      raise exception 'Could not safely replace the rotating Roguelite pack selection.';
    end if;
    v_definition:=substring(v_definition from 1 for v_start-1)
      ||'  -- roguelite_pack_rotation_746: pin up to two packs and avoid the prior offers.'
      ||chr(10)
      ||'  pack_items:=public.bf_roguelite_rotating_pack_offers(p_run,bargain_discount,mythic_discount,ticket_discount);'
      ||chr(10)||chr(10)
      ||substring(v_definition from v_end);
  end if;

  v_old:=$old$    order by (c.id=any(r.saved_relic_ids)) desc,gen_random_uuid()
    limit 3$old$;
  v_new:=$new$    order by (c.id=any(r.saved_relic_ids)) desc,
      (not exists(
        select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) previous
        where previous->>'kind'='relic' and previous->>'id'=c.id
      )) desc,
      gen_random_uuid()
    limit 3$new$;
  if strpos(v_definition,'roguelite_pack_rotation_746')>0
    and strpos(v_definition,'previous->>''kind''=''relic''')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely prioritize new Roguelite relic offers.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  end if;

  v_old:=$old$having count(distinct a.id)>=3
        and count(distinct a.id) filter (where a.rarity='mythical')>=1
      order by gen_random_uuid()
      limit 3$old$;
  v_new:=$new$having count(distinct a.id)>=3
        and count(distinct a.id) filter (where a.rarity='mythical')>=1
      order by exists(
        select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) previous
        where previous->>'ability_id'=ability.id
      ),gen_random_uuid()
      limit 3$new$;
  if strpos(v_definition,'previous->>''ability_id''=ability.id')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not safely rotate Roguelite ability packs.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  end if;

  execute v_definition;
end
$shop_rotation_patch$;

do $action_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_definition,'elsif p_action=''reroll_shop'' then')>0 then
    return;
  end if;

  v_old:=$old$draft_pack jsonb:='[]'::jsonb; selected_card public.cards;$old$;
  v_new:=$new$draft_pack jsonb:='[]'::jsonb; selected_card public.cards;
  save_pack_item boolean; shop_after_reroll jsonb;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Roguelite shop action state.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$p_action not in ('buy_shop_item','save_relic','upgrade_card','edit_deck','create_deck','rename_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$old$;
  v_new:=$new$p_action not in ('buy_shop_item','save_relic','save_pack','reroll_shop','upgrade_card','edit_deck','create_deck','rename_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely register Rogue Run pack actions.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck','buy_shop_item','rename_deck')$old$;
  v_new:=$new$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck','buy_shop_item','rename_deck','save_pack','reroll_shop')$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely enable pack actions before a Roguelite retry.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$  elsif p_action='save_relic' then$old$;
  v_new:=$new$  elsif p_action='save_pack' then
    item_id:=p_payload->>'item_id';
    select value into item from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) value
      where value->>'id'=item_id and value->>'kind'='pack';
    if item is null then raise exception 'That pack is not in the current shop.'; end if;
    if coalesce((item->>'purchased')::boolean,false) then raise exception 'A purchased pack cannot be saved.'; end if;
    save_pack_item:=not (item_id=any(coalesce(r.saved_pack_ids,'{}'::text[])));
    if save_pack_item and cardinality(coalesce(r.saved_pack_ids,'{}'::text[]))>=2 then
      raise exception 'You can save up to two packs at a time.';
    end if;
    update public.bf_complex_roguelite_runs set
      saved_pack_ids=case when save_pack_item
        then array_append(coalesce(saved_pack_ids,'{}'::text[]),item_id)
        else array_remove(coalesce(saved_pack_ids,'{}'::text[]),item_id) end,
      shop=(select coalesce(jsonb_agg(
        case when value->>'id'=item_id
          then jsonb_set(value,'{saved}',to_jsonb(save_pack_item),true)
          else value end order by ordinal
      ),'[]'::jsonb)
      from jsonb_array_elements(shop) with ordinality as offers(value,ordinal)),
      updated_at=clock_timestamp()
    where id=r.id;

  elsif p_action='save_relic' then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Roguelite pack saving.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$  elsif p_action='buy_shop_item' then$old$;
  v_new:=$new$  elsif p_action='reroll_shop' then
    if p_payload->>'currency'='coins' then
      insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
      update public.bf_wallets set balance=balance-1000,updated_at=clock_timestamp()
        where user_id=uid and balance>=1000;
      if not found then
        raise exception 'You need % more coins to reroll the shop.',
          greatest(0,1000-coalesce((select balance from public.bf_wallets where user_id=uid),0));
      end if;
      insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
        values(uid,'roguelite-shop-reroll:'||p_request::text,'complex_roguelite',-1000,
          jsonb_build_object('source','complex_roguelite_shop_reroll','run_id',r.id));
    elsif p_payload->>'currency'='RP' then
      if r.rogue_points<10 then raise exception 'You need % more Rogue Points to reroll the shop.',10-r.rogue_points; end if;
      update public.bf_complex_roguelite_runs
        set rogue_points=rogue_points-10,updated_at=clock_timestamp()
        where id=r.id;
    else
      raise exception 'Choose coins or Rogue Points to reroll the shop.';
    end if;

    shop_after_reroll:=public.bf_roguelite_refresh_shop(r.id);
    if exists(
      select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) prior
      where prior->>'id'='draft_pack_16'
        and coalesce((prior->>'purchased')::boolean,false)
    ) then
      select coalesce(jsonb_agg(
        case when offer->>'id'='draft_pack_16'
          then jsonb_set(offer,'{purchased}','true'::jsonb,true)
          else offer end order by ordinal
      ),'[]'::jsonb)
      into shop_after_reroll
      from jsonb_array_elements(shop_after_reroll)
        with ordinality as offers(offer,ordinal);
    end if;
    update public.bf_complex_roguelite_runs
      set shop=shop_after_reroll,updated_at=clock_timestamp()
      where id=r.id;

  elsif p_action='buy_shop_item' then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely add Rogue Run shop rerolls.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$      update public.bf_complex_roguelite_runs set shop=(select jsonb_agg(
        case when value->>'id'=item_id then
          jsonb_set(jsonb_set(value,'{purchased}','true'::jsonb),'{ticket_discount}','false'::jsonb)
        when (value->>'ticket_discount')::boolean is true then$old$;
  v_new:=$new$      update public.bf_complex_roguelite_runs set
        saved_pack_ids=array_remove(coalesce(saved_pack_ids,'{}'::text[]),item_id),
        shop=(select jsonb_agg(
        case when value->>'id'=item_id then
          jsonb_set(jsonb_set(value,'{purchased}','true'::jsonb),'{ticket_discount}','false'::jsonb)
        when (value->>'ticket_discount')::boolean is true then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely unpin a purchased Rogue Run pack.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$if coalesce((r.upgrades->>'discount_ticket')::boolean,false) then$old$;
  v_new:=$new$if p_action='buy_shop_item' and coalesce((r.upgrades->>'discount_ticket')::boolean,false) then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Could not safely scope Rogue Run shop discounts to purchases.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  execute v_definition;
end
$action_patch$;

notify pgrst,'reload schema';
commit;
