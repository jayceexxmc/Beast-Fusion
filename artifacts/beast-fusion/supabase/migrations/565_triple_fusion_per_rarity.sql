begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Keep the four-card total cap and add an independent rarity-tier cap.
create or replace function public.bf_triple_deck_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  triple_count integer;
begin
  select count(*)
  into triple_count
  from unnest(new.card_ids) selected(card_id)
  join public.cards c on c.id = selected.card_id
  where public.bf_variant_card(to_jsonb(c), new.owner_id)->>'tertiary_element' is not null;

  if triple_count > 4 then
    raise exception 'A deck can contain at most four triple-element cards (including repeated copies and equipped prize variants)';
  end if;

  if exists (
    select 1
    from unnest(new.card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id
    where public.bf_variant_card(to_jsonb(c), new.owner_id)->>'tertiary_element' is not null
    group by lower(public.bf_variant_card(to_jsonb(c), new.owner_id)->>'rarity')
    having count(*) > 1
  ) then
    raise exception 'A deck can contain at most one triple-element card per rarity tier';
  end if;

  return new;
end;
$$;

-- Match creation also validates saved decks, including decks saved before this rule.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
  marker constant text := 'Only one triple-element card is allowed in this rarity tier';
  anchor constant text := '  if (select count(*) from unnest(d.card_ids)x join public.cards c on c.id=x where public.bf_variant_card(to_jsonb(c),p_user)->>''tertiary_element'' is not null)>4 then raise exception ''Deck has more than four triple-element cards; repair it before playing'';end if;';
  addition constant text := $insert$  if exists (
    select 1
    from unnest(d.card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id
    where public.bf_variant_card(to_jsonb(c), p_user)->>'tertiary_element' is not null
    group by lower(public.bf_variant_card(to_jsonb(c), p_user)->>'rarity')
    having count(*) > 1
  ) then
    raise exception 'Only one triple-element card is allowed in this rarity tier; repair it before playing';
  end if;
$insert$;
begin
  if position(marker in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Could not find the verified triple-card check in bf_deck';
  end if;
  execute replace(definition, anchor, addition || anchor);
end;
$patch$;

-- Saved Complex Mode decks retain the existing three/four-per-rarity limits.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_complex_deck_save(uuid,text,uuid[])'::regprocedure);
  marker constant text := 'Only one triple-element Fusion is allowed per rarity tier';
  anchor constant text := '  if p_deck_id is null then';
  addition constant text := $insert$  if exists (
    select 1
    from unnest(p_card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = uid
    where c.category = 'Fusion'
      and (
        select count(distinct lower(component.element))
        from unnest(array[c.element, c.secondary_element, c.tertiary_element]) component(element)
        where component.element is not null
      ) = 3
    group by lower(c.rarity)
    having count(*) > 1
  ) then
    raise exception 'Only one triple-element Fusion is allowed per rarity tier';
  end if;

$insert$;
begin
  if position(marker in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Could not find the verified save point in bf_complex_deck_save';
  end if;
  execute replace(definition, anchor, addition || anchor);
end;
$patch$;

-- Return the card category and reject legacy decks that violate the new rule
-- before a match room is created.
create or replace function public.bf_complex_match_deck_cards(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cards jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'cardId', c.id::text,
    'name', c.name,
    'rarity', lower(c.rarity),
    'category', c.category,
    'elements', to_jsonb(array_remove(array[
      initcap(lower(c.element)),
      initcap(lower(c.secondary_element)),
      initcap(lower(c.tertiary_element))
    ], null)),
    'abilityId', c.complex_ability_id
  ) order by selected.ordinality)
  into v_cards
  from public.bf_complex_decks d
  cross join lateral unnest(d.card_ids) with ordinality as selected(card_id, ordinality)
  join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
  where d.id = p_deck and d.owner_id = p_user;

  if jsonb_array_length(coalesce(v_cards, '[]'::jsonb)) <> 16 then
    raise exception 'This saved deck is no longer valid. Rebuild it before using it.';
  end if;

  if exists (
    select 1
    from public.bf_complex_decks d
    cross join lateral unnest(d.card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
    where d.id = p_deck and d.owner_id = p_user
      and c.category = 'Fusion'
      and (
        select count(distinct lower(component.element))
        from unnest(array[c.element, c.secondary_element, c.tertiary_element]) component(element)
        where component.element is not null
      ) = 3
    group by lower(c.rarity)
    having count(*) > 1
  ) then
    raise exception 'This saved deck has more than one triple-element Fusion in a rarity tier. Rebuild it before playing.';
  end if;

  return v_cards;
end;
$$;

-- Bot decks must also honor one triple-element Fusion per rarity tier.
create or replace function public.bf_complex_match_bot_cards(p_user uuid, p_seed uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_card record;
  v_cards jsonb := '[]'::jsonb;
  v_rarity_counts jsonb := '{}'::jsonb;
  v_ability_counts jsonb := '{}'::jsonb;
  v_triple_rarity_counts jsonb := '{}'::jsonb;
  v_rarity text;
  v_ability text;
  v_rarity_count integer;
  v_ability_count integer;
  v_triple_rarity_count integer;
  v_is_triple_fusion boolean;
  v_count integer := 0;
begin
  for v_card in
    select c.id, c.name, c.rarity, c.category, c.element, c.secondary_element,
      c.tertiary_element, c.complex_ability_id
    from public.cards c
    left join public.bf_shared_defaults shared_art
      on shared_art.identity = c.discovery_identity
    where c.owner_id = p_user
      and c.copies > 0
      and c.complex_ability_id is not null
      and (
        nullif(btrim(c.image_path), '') is not null
        or nullif(btrim(c.shared_image_path), '') is not null
        or nullif(btrim(shared_art.image_path), '') is not null
        or exists (
          select 1
          from public.bf_variant_equips equipped
          join public.bf_card_variants variant on variant.id = equipped.variant_id
          where equipped.card_id = c.id
            and equipped.user_id = p_user
            and nullif(btrim(variant.image_path), '') is not null
        )
      )
      and (
        not coalesce((select art_only from public.bf_catalog_presentation where singleton), false)
        or nullif(btrim(c.shared_image_path), '') is not null
        or nullif(btrim(shared_art.image_path), '') is not null
        or exists (
          select 1
          from public.bf_variant_equips equipped
          join public.bf_card_variants variant on variant.id = equipped.variant_id
          where equipped.card_id = c.id
            and equipped.user_id = p_user
            and nullif(btrim(variant.image_path), '') is not null
        )
      )
    order by md5(c.id::text || coalesce(p_seed::text, ''))
  loop
    v_rarity := lower(v_card.rarity);
    v_ability := v_card.complex_ability_id;
    v_rarity_count := coalesce((v_rarity_counts->>v_rarity)::integer, 0);
    v_ability_count := coalesce((v_ability_counts->>v_ability)::integer, 0);
    v_is_triple_fusion := v_card.category = 'Fusion' and (
      select count(distinct lower(component.element))
      from unnest(array[v_card.element, v_card.secondary_element, v_card.tertiary_element]) component(element)
      where component.element is not null
    ) = 3;
    v_triple_rarity_count := coalesce((v_triple_rarity_counts->>v_rarity)::integer, 0);

    if v_rarity_count >= 4 then continue; end if;
    if v_rarity_count = 3 and exists (
      select 1 from jsonb_each_text(v_rarity_counts) counts
      where counts.value::integer >= 4
    ) then continue; end if;
    if v_is_triple_fusion and v_triple_rarity_count >= 1 then continue; end if;
    if v_ability in ('mimicry', 'zombificate', 'eco_builder', 'geyser')
      and v_ability_count >= 1 then continue; end if;

    v_cards := v_cards || jsonb_build_array(jsonb_build_object(
      'cardId', v_card.id::text,
      'name', v_card.name,
      'rarity', v_rarity,
      'category', v_card.category,
      'elements', to_jsonb(array_remove(array[
        initcap(lower(v_card.element)),
        initcap(lower(v_card.secondary_element)),
        initcap(lower(v_card.tertiary_element))
      ], null)),
      'abilityId', v_ability
    ));
    v_rarity_counts := jsonb_set(v_rarity_counts, array[v_rarity], to_jsonb(v_rarity_count + 1), true);
    v_ability_counts := jsonb_set(v_ability_counts, array[v_ability], to_jsonb(v_ability_count + 1), true);
    if v_is_triple_fusion then
      v_triple_rarity_counts := jsonb_set(v_triple_rarity_counts, array[v_rarity], to_jsonb(v_triple_rarity_count + 1), true);
    end if;
    v_count := v_count + 1;
    exit when v_count = 16;
  end loop;

  if v_count <> 16 then
    raise exception 'Your collection needs 16 cards with available artwork and Complex Mode abilities for a legal bot deck.';
  end if;
  return v_cards;
end;
$$;

commit;
