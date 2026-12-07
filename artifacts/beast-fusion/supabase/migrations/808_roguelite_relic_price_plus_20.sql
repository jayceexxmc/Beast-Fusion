begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $roguelite_relic_price_plus_20_808$
declare
  v_definition text;
  v_old text:=$old$else 30 end)+30 /* roguelite_relic_price_increase_760 */$old$;
  v_new text:=$new$else 30 end)+50 /* roguelite_relic_price_increase_760 */ /* roguelite_relic_price_increase_808 */$new$;
  v_relic_object text:=$old$'kind','relic','purchased',false,'saved',picked.pinned$old$;
  v_relic_object_new text:=$new$'price_version',808,'kind','relic','purchased',false,'saved',picked.pinned$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_refresh_shop(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run shop refresh function was not found.';
  end if;

  if strpos(v_definition,'roguelite_relic_price_increase_808')=0 then
    if strpos(v_definition,'roguelite_relic_price_increase_760')=0 then
      raise exception 'The previous Rogue Run relic price increase is missing.';
    end if;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely increase generated Rogue Run relic prices.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_count:=(length(v_definition)-length(replace(v_definition,v_relic_object,'')))/length(v_relic_object);
    if v_count<>1 then
      raise exception 'Could not safely version generated Rogue Run relic offers.';
    end if;
    v_definition:=replace(v_definition,v_relic_object,v_relic_object_new);
    execute v_definition;
  elsif strpos(v_definition,'else 30 end)+50 /* roguelite_relic_price_increase_760 */')=0
    or strpos(v_definition,'''price_version'',808,''kind'',''relic''')=0 then
    raise exception 'The Rogue Run relic price increase is only partially installed.';
  end if;
end
$roguelite_relic_price_plus_20_808$;

do $roguelite_relic_offer_preflight_808$
begin
  if exists(
    select 1
    from public.bf_complex_roguelite_runs r
    cross join lateral jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offers(offer)
    where r.status in ('active','awaiting_life')
      and offer->>'kind'='relic'
      and not coalesce((offer->>'purchased')::boolean,false)
      and coalesce((offer->>'price_version')::integer,0)<808
      and (
        coalesce(offer->>'cost','') !~ '^[0-9]+$'
        or (offer ? 'original_cost' and coalesce(offer->>'original_cost','') !~ '^[0-9]+$')
      )
  ) then
    raise exception 'An active Rogue Run contains an invalid relic price; refusing to update offers.';
  end if;
end
$roguelite_relic_offer_preflight_808$;

-- Raise currently displayed relic offers by 20 RP, preserving saved offer state and discount labels.
update public.bf_complex_roguelite_runs r
set shop=(
  select coalesce(jsonb_agg(
    case
      when offer->>'kind'='relic'
        and not coalesce((offer->>'purchased')::boolean,false)
        and coalesce((offer->>'price_version')::integer,0)<808
        then (offer||jsonb_build_object(
          'cost',(offer->>'cost')::integer+20,
          'price_version',808
        ))||case when offer ? 'original_cost'
          then jsonb_build_object('original_cost',(offer->>'original_cost')::integer+20)
          else '{}'::jsonb
        end
      else offer
    end order by offers.ordinality
  ),'[]'::jsonb)
  from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb))
    with ordinality as offers(offer,ordinality)
),
updated_at=clock_timestamp()
where r.status in ('active','awaiting_life')
  and exists(
    select 1 from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) offers(offer)
    where offer->>'kind'='relic'
      and not coalesce((offer->>'purchased')::boolean,false)
      and coalesce((offer->>'price_version')::integer,0)<808
  );

do $roguelite_relic_price_confirmation_808$
declare
  v_definition text;
  v_old text:=$old$if (item_id='mythic_pack' or item->>'kind'='ability_mythic_pack')
      and p_payload ? 'expected_cost'
      and (p_payload->>'expected_cost')::integer<>price then
      raise exception 'The Mythic pack price changed. Refresh the shop before buying.';$old$;
  v_new text:=$new$if (item_id='mythic_pack' or item->>'kind' in ('ability_mythic_pack','relic'))
      and p_payload ? 'expected_cost'
      and (p_payload->>'expected_cost')::integer<>price then
      raise exception 'The item price changed. Refresh the shop before buying.';$new$;
  v_old_price text:=$old$price:=(item->>'cost')::integer;$old$;
  v_new_price text:=$new$price:=(item->>'cost')::integer; -- roguelite_relic_price_confirmation_808$new$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run action function was not found.';
  end if;

  if strpos(v_definition,'roguelite_relic_price_confirmation_808')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add Rogue Run relic price confirmation.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    v_count:=(length(v_definition)-length(replace(v_definition,v_old_price,'')))/length(v_old_price);
    if v_count<>1 then
      raise exception 'Could not safely mark the Rogue Run relic price confirmation.';
    end if;
    v_definition:=replace(v_definition,v_old_price,v_new_price);
    execute v_definition;
  elsif strpos(v_definition,'item->>''kind'' in (''ability_mythic_pack'',''relic'')')=0
    or strpos(v_definition,'roguelite_relic_price_confirmation_808')=0 then
    raise exception 'Rogue Run relic price confirmation is only partially installed.';
  end if;
end
$roguelite_relic_price_confirmation_808$;

notify pgrst,'reload schema';
commit;
