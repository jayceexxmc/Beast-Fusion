begin;

alter table public.bf_trade_offers
  add column if not exists buyer_note text not null default '';

alter table public.bf_trade_offers
  drop constraint if exists bf_trade_offers_buyer_note_length_check;
alter table public.bf_trade_offers
  add constraint bf_trade_offers_buyer_note_length_check
  check (char_length(buyer_note) <= 500);

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition := pg_get_functiondef('public.bf_trade_market_state_unchecked()'::regprocedure);
  old_fragment := $old$'buyer_assets',o.buyer_assets,'seller_assets',o.seller_assets,'counter_count',o.counter_count,$old$;
  new_fragment := $new$'buyer_assets',o.buyer_assets,'seller_assets',o.seller_assets,'buyer_note',o.buyer_note,'counter_count',o.counter_count,$new$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not locate trade offer fields in bf_trade_market_state_unchecked';
  end if;
  execute replace(definition, old_fragment, new_fragment);

  definition := pg_get_functiondef('public.bf_trade_market_action_unchecked(text,jsonb)'::regprocedure);
  old_fragment := $old$actor_bundle jsonb;bundle jsonb;title_value text;description_value text;result jsonb;other_id uuid;turn integer;$old$;
  new_fragment := $new$actor_bundle jsonb;bundle jsonb;title_value text;description_value text;result jsonb;other_id uuid;turn integer;offer_note text;$new$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not locate declarations in bf_trade_market_action_unchecked';
  end if;
  definition := replace(definition, old_fragment, new_fragment);

  old_fragment := $old$insert into public.bf_trade_offers(listing_id,buyer_id,seller_id,status) values(listing.id,uid,listing.seller_id,'pending_seller') returning * into offer;$old$;
  new_fragment := $new$offer_note:=trim(coalesce(p_payload->>'buyer_note',''));
  if char_length(offer_note)>500 then raise exception 'Keep the note under 500 characters.';end if;
  insert into public.bf_trade_offers(listing_id,buyer_id,seller_id,status,buyer_note)
  values(listing.id,uid,listing.seller_id,'pending_seller',offer_note) returning * into offer;$new$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not locate offer creation in bf_trade_market_action_unchecked';
  end if;
  execute replace(definition, old_fragment, new_fragment);
end
$migration$;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition := pg_get_functiondef('public.bf_trade_card_art_preview_unchecked(uuid)'::regprocedure);

  old_fragment := $old$c public.cards;$old$;
  new_fragment := $new$c public.cards;
  equipped_variant public.bf_card_variants;$new$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not locate card declaration in bf_trade_card_art_preview_unchecked';
  end if;
  definition := replace(definition, old_fragment, new_fragment);

  old_fragment := $old$select * into c from public.cards where id=p_card;$old$;
  new_fragment := $new$select * into c from public.cards where id=p_card;
  select v.* into equipped_variant
  from public.bf_variant_equips e
  join public.bf_card_variants v on v.id=e.variant_id
  where e.user_id=c.owner_id and e.card_id=c.id
  limit 1;$new$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not locate card query in bf_trade_card_art_preview_unchecked';
  end if;
  definition := replace(definition, old_fragment, new_fragment);

  old_fragment := $old$return jsonb_build_object(
    'is_owner',c.owner_id=uid,
    'image_path',case when c.owner_id=uid then c.image_path else null end,
    'shared_image_path',c.shared_image_path
  );$old$;
  new_fragment := $new$return jsonb_build_object(
    'is_owner',c.owner_id=uid,
    'image_path',case when c.owner_id=uid and equipped_variant.id is null then c.image_path else null end,
    'shared_image_path',coalesce(equipped_variant.image_path,c.shared_image_path),
    'card',jsonb_build_object(
      'id',c.id,
      'name',coalesce(nullif(c.shared_name,''),c.name) ||
        case when equipped_variant.id is null then '' else ' · ' || equipped_variant.label end,
      'element',c.element,
      'secondary_element',c.secondary_element,
      'tertiary_element',c.tertiary_element,
      'power',c.power,
      'copies',c.copies,
      'rarity',c.rarity,
      'category',c.category,
      'image_path',case when c.owner_id=uid and equipped_variant.id is null then c.image_path else null end,
      'shared_image_path',coalesce(equipped_variant.image_path,c.shared_image_path),
      'crop_x',case when equipped_variant.id is null then c.crop_x else 50 end,
      'crop_y',case when equipped_variant.id is null then c.crop_y else 50 end,
      'variant_id',equipped_variant.id,
      'standalone_variant_id',c.standalone_variant_id,
      'species',c.species,
      'art_seed',c.art_seed,
      'scientific_name',(select a.scientific_name from public.bf_animal_catalog a where a.id=c.source_catalog_id),
      'is_golden',coalesce(c.is_golden,false),
      'is_monochrome',coalesce(c.is_monochrome,false),
      'cosmetics',coalesce((
        select jsonb_object_agg(chosen.kind,chosen.key)
        from (
          select distinct on (style.kind) style.kind,style.key
          from (
            select kind,key,1 as priority
            from public.bf_card_cosmetic_defaults
            where user_id=c.owner_id and card_id=c.id
            union all
            select kind,key,0 as priority
            from public.bf_cosmetic_items
            where user_id=c.owner_id and card_id=c.id
          ) style
          order by style.kind,style.priority desc
        ) chosen
      ),'{}'::jsonb)
    )
  );$new$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not locate response fields in bf_trade_card_art_preview_unchecked';
  end if;
  execute replace(definition, old_fragment, new_fragment);
end
$migration$;

commit;
