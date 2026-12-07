begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Apply the two-Mythical limit when players save a Complex Mode deck.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_complex_deck_save(uuid,text,uuid[])'::regprocedure);
  marker constant text := 'bf_complex_mythical_limit';
  anchor constant text := '  if p_deck_id is null then';
  addition constant text := $insert$  -- bf_complex_mythical_limit
  if (
    select count(*)
    from unnest(p_card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = uid and c.copies > 0
    where lower(c.rarity) = 'mythical'
  ) > 2 then
    raise exception 'A Complex Mode deck may contain at most two Mythical cards';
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

-- Older saved decks must also be checked when loaded into a match.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_complex_match_deck_cards(uuid,uuid)'::regprocedure);
  marker constant text := 'bf_complex_mythical_limit';
  anchor constant text := '  select jsonb_agg(jsonb_build_object(';
  addition constant text := $insert$  -- bf_complex_mythical_limit
  if (
    select count(*)
    from public.bf_complex_decks d
    cross join lateral unnest(d.card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
    where d.id = p_deck and d.owner_id = p_user and lower(c.rarity) = 'mythical'
  ) > 2 then
    raise exception 'This saved deck has more than two Mythical cards. Rebuild it before playing.';
  end if;

$insert$;
begin
  if position(marker in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Could not find the verified load point in bf_complex_match_deck_cards';
  end if;
  execute replace(definition, anchor, addition || anchor);
end;
$patch$;

-- Bot-created decks obey the same rarity cap.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_complex_match_bot_cards(uuid,uuid)'::regprocedure);
  marker constant text := 'bf_complex_mythical_limit';
  anchor constant text := 'if v_rarity_count >= 4 then continue; end if;';
  addition constant text := $insert$-- bf_complex_mythical_limit
    if v_rarity = 'mythical' and v_rarity_count >= 2 then continue; end if;
    $insert$;
begin
  if position(marker in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Could not find the verified rarity check in bf_complex_match_bot_cards';
  end if;
  execute replace(definition, anchor, addition || anchor);
end;
$patch$;

notify pgrst, 'reload schema';
commit;
