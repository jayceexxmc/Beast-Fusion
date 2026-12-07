begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_complex_match_deck_cards(p_user uuid, p_deck uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_card_ids uuid[];
  v_cards jsonb;
  v_unavailable text[];
  v_is_roguelite boolean;
begin
  select d.card_ids into v_card_ids
  from public.bf_complex_decks d
  where d.id = p_deck and d.owner_id = p_user;

  if not found then
    raise exception 'Choose a saved Complex Mode deck before starting a match.';
  end if;

  if cardinality(v_card_ids) <> 16 then
    raise exception 'A Complex Mode deck must contain exactly 16 cards; this deck has %.',
      coalesce(cardinality(v_card_ids), 0);
  end if;

  if (select count(distinct card_id) from unnest(v_card_ids) selected(card_id)) <> 16 then
    raise exception 'This saved deck contains duplicate cards. Remove the duplicate card before playing.';
  end if;

  select exists (
    select 1
    from public.bf_complex_roguelite_battles b
    join public.bf_complex_roguelite_runs r on r.id = b.run_id
    where b.player_deck_id = p_deck and r.user_id = p_user
  ) into v_is_roguelite;

  if not v_is_roguelite then
    if (
      select count(*)
      from unnest(v_card_ids) selected(card_id)
      join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
      where lower(c.rarity) = 'mythical'
    ) > 2 then
      raise exception 'This deck has more than two Mythical cards. Remove a Mythical card before playing.';
    end if;

    if (
      select count(*)
      from unnest(v_card_ids) selected(card_id)
      join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
      where coalesce(c.is_golden, false)
    ) > 1 then
      raise exception 'This deck has more than one Golden card. Remove a Golden card before playing.';
    end if;

    if (
      select count(*)
      from unnest(v_card_ids) selected(card_id)
      join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
      where coalesce(c.is_monochrome, false)
    ) > 1 then
      raise exception 'This deck has more than one Monochrome card. Remove a Monochrome card before playing.';
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'cardId', c.id::text,
    'name', c.name,
    'rarity', lower(c.rarity),
    'category', c.category,
    'elements', to_jsonb(array_remove(array[
      initcap(lower(c.element)),
      initcap(lower(c.secondary_element)),
      initcap(lower(c.tertiary_element))
    ], null)),
    'abilityId', c.complex_ability_id,
    'isGolden', coalesce(c.is_golden, false),
    'isMonochrome', coalesce(c.is_monochrome, false)
  ) order by selected.ordinality), '[]'::jsonb)
  into v_cards
  from unnest(v_card_ids) with ordinality as selected(card_id, ordinality)
  join public.cards c on c.id = selected.card_id
    and c.owner_id = p_user
    and (v_is_roguelite or c.copies > 0);

  if jsonb_array_length(v_cards) <> 16 then
    select coalesce(array_agg(
      coalesce(c.name, 'Card no longer in collection')
      || case
        when c.id is null then ''
        when c.copies <= 0 and not v_is_roguelite then ' (no copies available)'
        else ''
      end
      order by selected.ordinality
    ), '{}'::text[])
    into v_unavailable
    from unnest(v_card_ids) with ordinality as selected(card_id, ordinality)
    left join public.cards c on c.id = selected.card_id and c.owner_id = p_user
    where c.id is null or (not v_is_roguelite and c.copies <= 0);

    if v_is_roguelite then
      raise exception 'Only % of 16 run-deck cards are available in your collection. Edit the run deck to replace unavailable cards.',
        jsonb_array_length(v_cards);
    end if;

    raise exception 'Only % of 16 saved-deck cards are owned and available: %. Rebuild the deck to replace them.',
      jsonb_array_length(v_cards), array_to_string(v_unavailable, ', ');
  end if;

  if not v_is_roguelite and exists (
    select 1
    from unnest(v_card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
    where c.category = 'Fusion'
      and (
        select count(distinct lower(component.element))
        from unnest(array[c.element, c.secondary_element, c.tertiary_element]) component(element)
        where component.element is not null
      ) = 3
    group by lower(c.rarity)
    having count(*) > 1
  ) then
    raise exception 'This deck has more than one triple-element Fusion in a rarity tier. Remove one of those Fusions before playing.';
  end if;

  return v_cards;
end;
$$;

commit;
