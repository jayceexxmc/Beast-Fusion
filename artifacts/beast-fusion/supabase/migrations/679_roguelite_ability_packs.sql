begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure);
  if strpos(v_definition,'ability_mythic_pack_')=0 then
    v_old:=$old$result:=pack_items||jsonb_build_array($old$;
    v_new:=$new$pack_items:=pack_items||(
    select coalesce(jsonb_agg(offer.item_offer order by selected.id,offer.sort_order),'[]'::jsonb)
    from (
      select ability.id,ability.name
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
      join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where not ability.fakimal_only
        and not coalesce(sd.exclusive,false)
        and public.bf_roguelite_card_has_art(a.id)
      group by ability.id,ability.name
      having count(distinct a.id)>=3
        and count(distinct a.id) filter (where a.rarity='mythical')>=1
      order by gen_random_uuid()
      limit 3
    ) selected
    cross join lateral (
      values
        (1,jsonb_build_object(
          'id','ability_pack_'||selected.id,
          'name',selected.name||' Pack',
          'description','3 random cards with the '||selected.name||' ability · 5% Mythic, 10% Legendary chance each',
          'cost',30-bargain_discount-ticket_discount,
          'base_cost',30-bargain_discount,
          'ticket_discount',ticket_discount>0,
          'kind','ability_pack',
          'ability_id',selected.id,
          'visual_id','wild_pack',
          'purchased',false
        )),
        (2,jsonb_build_object(
          'id','ability_mythic_pack_'||selected.id,
          'name','Mythic '||selected.name||' Pack',
          'description','3 '||selected.name||' cards · 1 guaranteed Mythic; other cards use Wild Pack odds',
          'cost',50-bargain_discount-mythic_discount-ticket_discount,
          'base_cost',50-bargain_discount-mythic_discount,
          'ticket_discount',ticket_discount>0,
          'kind','ability_mythic_pack',
          'ability_id',selected.id,
          'visual_id','wild_pack',
          'purchased',false
        ))
    ) offer(sort_order,item_offer)
  );
  result:=pack_items||jsonb_build_array($new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite shop refresh changed; refusing to add ability packs to an unexpected function.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;

  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  if strpos(v_definition,'ability_mythic_pack')=0 then
    v_old:=$old$elsif item->>'kind'='pack' then$old$;
    v_new:=$new$elsif item->>'kind' in ('pack','ability_pack','ability_mythic_pack') then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite purchase action changed; refusing to add ability-pack purchases.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$if item_id='mythic_pack' and counter=1 then draw_rarity:='mythical';$old$;
    v_new:=$new$if (item_id='mythic_pack' or item->>'kind'='ability_mythic_pack') and counter=1 then draw_rarity:='mythical';$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite Mythic pack draw changed; refusing to add guaranteed ability Mythics.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$where catalog.complex_ability_id is not null and (element_filter is null or a.element=element_filter)$old$;
    v_new:=$new$where catalog.complex_ability_id is not null
              and (item->>'ability_id' is null or catalog.complex_ability_id=item->>'ability_id')
              and (item->>'ability_id' is null or public.bf_roguelite_card_has_art(a.id))
              and (element_filter is null or a.element=element_filter)$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>2 then
      raise exception 'Roguelite card pack filters changed; refusing to add ability-specific card pools.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$if item_id='mythic_pack' and counter=1 then$old$;
    v_new:=$new$if (item_id='mythic_pack' or item->>'kind'='ability_mythic_pack') and counter=1 then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Roguelite Mythic pack fallback changed; refusing to weaken the guaranteed Mythic rule.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$patch$;

commit;
