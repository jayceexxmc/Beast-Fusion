begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef(
    'public.bf_roguelite_rotating_pack_offers(uuid,integer,integer,integer)'::regprocedure
  ) into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run rotating pack function was not found.';
  end if;

  v_old:=$old$'cost',80-p_bargain_discount-p_mythic_discount-p_ticket_discount,'base_cost',80-p_bargain_discount-p_mythic_discount,'ticket_discount',p_ticket_discount>0,$old$;
  v_new:=$new$'cost',120-p_bargain_discount-p_mythic_discount-p_ticket_discount,'base_cost',120-p_bargain_discount-p_mythic_discount,'price_version',806,'ticket_discount',p_ticket_discount>0,$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The standard Mythic Pack price anchor changed; refusing to alter the Rogue Run shop.';
  end if;
  execute v_definition;

  select pg_get_functiondef(
    'public.bf_roguelite_rotating_ability_pack_offers(uuid,integer,integer,integer)'::regprocedure
  ) into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run ability-pack function was not found.';
  end if;

  v_old:=$old$'cost',50-p_bargain_discount-p_mythic_discount-p_ticket_discount,
      'base_cost',50-p_bargain_discount-p_mythic_discount,
      'ticket_discount',p_ticket_discount>0,$old$;
  v_new:=$new$'cost',120-p_bargain_discount-p_mythic_discount-p_ticket_discount,
      'base_cost',120-p_bargain_discount-p_mythic_discount,
      'price_version',806,
      'ticket_discount',p_ticket_discount>0,$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The Mythic Ability Pack price anchor changed; refusing to alter the Rogue Run shop.';
  end if;
  execute v_definition;

  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run action function was not found.';
  end if;

  v_old:=$old$price:=(item->>'cost')::integer;
    if item->>'currency'='coins' then$old$;
  v_new:=$new$price:=(item->>'cost')::integer;
    if (item_id='mythic_pack' or item->>'kind'='ability_mythic_pack')
      and p_payload ? 'expected_cost'
      and (p_payload->>'expected_cost')::integer<>price then
      raise exception 'The Mythic pack price changed. Refresh the shop before buying.';
    end if;
    if item->>'currency'='coins' then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count=1 then
    v_definition:=replace(v_definition,v_old,v_new);
  elsif strpos(v_definition,v_new)=0 then
    raise exception 'The Mythic pack price confirmation anchor changed; refusing to alter Rogue Run purchases.';
  end if;
  execute v_definition;
end
$migration$;

-- Update only unpurchased Mythic offers in runs that are still in progress.
-- Keep discounts, including Mystery Merchant's saved 25% reduction, intact.
update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(
    case when price.delta>0
      and not coalesce((offer->>'purchased')::boolean,false)
      and coalesce((offer->>'price_version')::integer,0)<806 then
      (
        offer||jsonb_build_object(
          'base_cost',coalesce((offer->>'base_cost')::integer,(offer->>'cost')::integer)+price.delta,
          'cost',case when coalesce((offer->>'mystery_discount')::boolean,false)
            then ceil((
              coalesce((offer->>'base_cost')::integer,(offer->>'cost')::integer)
              +price.delta
              -case when coalesce((offer->>'ticket_discount')::boolean,false) then 5 else 0 end
            )::numeric*0.75)::integer
            else coalesce((offer->>'base_cost')::integer,(offer->>'cost')::integer)
              +price.delta
              -case when coalesce((offer->>'ticket_discount')::boolean,false) then 5 else 0 end
          end,
          'price_version',806
        )
      )||case when coalesce((offer->>'mystery_discount')::boolean,false)
        then jsonb_build_object(
          'original_cost',
          coalesce((offer->>'base_cost')::integer,(offer->>'cost')::integer)
          +price.delta
          -case when coalesce((offer->>'ticket_discount')::boolean,false) then 5 else 0 end
        )
        else '{}'::jsonb
      end
      else offer
    end order by offers.ordinality
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
    with ordinality as offers(offer,ordinality)
  cross join lateral (
    select case
      when offer->>'id'='mythic_pack' then 40
      when offer->>'kind'='ability_mythic_pack' then 70
      else 0
    end as delta
  ) price
),
updated_at=clock_timestamp()
where r.status in ('active','awaiting_life')
  and exists(
    select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offers(offer)
    where (offer->>'id'='mythic_pack' or offer->>'kind'='ability_mythic_pack')
      and not coalesce((offer->>'purchased')::boolean,false)
      and coalesce((offer->>'price_version')::integer,0)<806
  );

notify pgrst,'reload schema';
commit;
