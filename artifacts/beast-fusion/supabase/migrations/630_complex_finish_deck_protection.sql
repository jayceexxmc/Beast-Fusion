begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Keep the one-per-finish rule in the authoritative saved-deck write path.
do $patch$
declare
  v_definition text := pg_get_functiondef('public.bf_complex_deck_save(uuid,text,uuid[])'::regprocedure);
  v_marker constant text := 'bf_complex_finish_deck_limit';
  v_anchor constant text := '  if p_deck_id is null then';
  v_addition constant text := $insert$  -- bf_complex_finish_deck_limit
  if (
    select count(*)
    from unnest(p_card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = uid and c.copies > 0
    where coalesce(c.is_golden, false)
  ) > 1 then
    raise exception 'A Complex Mode deck may contain at most one Golden card';
  end if;
  if (
    select count(*)
    from unnest(p_card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = uid and c.copies > 0
    where coalesce(c.is_monochrome, false)
  ) > 1 then
    raise exception 'A Complex Mode deck may contain at most one Monochrome card';
  end if;

$insert$;
begin
  if position(v_marker in v_definition) > 0 then return; end if;
  if position(v_anchor in v_definition) = 0 then
    raise exception 'Could not find the verified save point in bf_complex_deck_save';
  end if;
  execute replace(v_definition, v_anchor, v_addition || v_anchor);
end;
$patch$;

-- Reject older saved decks that exceed either finish limit and pass finish
-- metadata through to the server-authoritative match engine.
do $patch$
declare
  v_definition text := pg_get_functiondef('public.bf_complex_match_deck_cards(uuid,uuid)'::regprocedure);
  v_marker constant text := 'bf_complex_finish_deck_limit';
  v_anchor constant text := '  select jsonb_agg(jsonb_build_object(';
  v_addition constant text := $insert$  -- bf_complex_finish_deck_limit
  if (
    select count(*)
    from public.bf_complex_decks d
    cross join lateral unnest(d.card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
    where d.id = p_deck and d.owner_id = p_user and coalesce(c.is_golden, false)
  ) > 1 then
    raise exception 'This saved deck has more than one Golden card. Rebuild it before playing.';
  end if;
  if (
    select count(*)
    from public.bf_complex_decks d
    cross join lateral unnest(d.card_ids) selected(card_id)
    join public.cards c on c.id = selected.card_id and c.owner_id = p_user and c.copies > 0
    where d.id = p_deck and d.owner_id = p_user and coalesce(c.is_monochrome, false)
  ) > 1 then
    raise exception 'This saved deck has more than one Monochrome card. Rebuild it before playing.';
  end if;

$insert$;
  v_json_anchor constant text := '    ''abilityId'', c.complex_ability_id';
  v_json_replacement constant text := '    ''abilityId'', c.complex_ability_id, ''isGolden'', coalesce(c.is_golden, false), ''isMonochrome'', coalesce(c.is_monochrome, false)';
begin
  if position('''isGolden''' in v_definition) = 0 then
    if position(v_json_anchor in v_definition) = 0 then
      raise exception 'Could not find the verified JSON output in bf_complex_match_deck_cards';
    end if;
    v_definition := replace(v_definition, v_json_anchor, v_json_replacement);
  end if;
  if position(v_marker in v_definition) = 0 then
    if position(v_anchor in v_definition) = 0 then
      raise exception 'Could not find the verified load point in bf_complex_match_deck_cards';
    end if;
    v_definition := replace(v_definition, v_anchor, v_addition || v_anchor);
  end if;
  if position('''isGolden''' in v_definition) = 0 or position(v_marker in v_definition) = 0 then
    raise exception 'Could not safely update finish handling in bf_complex_match_deck_cards';
  end if;
  execute v_definition;
end;
$patch$;

-- Bot decks use the same finish allowance as player decks and carry the
-- selected card's finish into the match.
do $patch$
declare
  v_definition text := pg_get_functiondef('public.bf_complex_match_bot_cards(uuid,uuid)'::regprocedure);
  v_marker constant text := 'bf_complex_finish_deck_limit';
  v_decl_anchor constant text := '  v_triple_rarity_count integer;';
  v_select_anchor constant text := '      c.tertiary_element, c.complex_ability_id';
  v_limit_anchor constant text := '    if v_is_triple_fusion and v_triple_rarity_count >= 1 then continue; end if;';
  v_json_anchor constant text := '      ''abilityId'', v_ability';
  v_count_anchor constant text := '    v_count := v_count + 1;';
begin
  if position(v_marker in v_definition) > 0 then return; end if;
  if position(v_decl_anchor in v_definition) = 0
    or position(v_select_anchor in v_definition) = 0
    or position(v_limit_anchor in v_definition) = 0
    or position(v_json_anchor in v_definition) = 0
    or position(v_count_anchor in v_definition) = 0 then
    raise exception 'Could not find the verified bot-deck validation points';
  end if;

  v_definition := replace(v_definition, v_decl_anchor,
    v_decl_anchor || E'\n  v_golden_count integer := 0;\n  v_monochrome_count integer := 0;');
  v_definition := replace(v_definition, v_select_anchor,
    '      c.tertiary_element, c.complex_ability_id, c.is_golden, c.is_monochrome');
  v_definition := replace(v_definition, v_limit_anchor,
    v_limit_anchor || E'\n    if coalesce(v_card.is_golden, false) and v_golden_count >= 1 then continue; end if;'
      || E'\n    if coalesce(v_card.is_monochrome, false) and v_monochrome_count >= 1 then continue; end if;');
  v_definition := replace(v_definition, v_json_anchor,
    v_json_anchor || E',\n      ''isGolden'', coalesce(v_card.is_golden, false),\n      ''isMonochrome'', coalesce(v_card.is_monochrome, false)');
  v_definition := replace(v_definition, v_count_anchor,
    E'    if coalesce(v_card.is_golden, false) then v_golden_count := v_golden_count + 1; end if;\n'
      || E'    if coalesce(v_card.is_monochrome, false) then v_monochrome_count := v_monochrome_count + 1; end if;\n'
      || v_count_anchor);
  v_definition := replace(v_definition, '  v_count integer := 0;',
    '  v_count integer := 0;' || E'\n  -- bf_complex_finish_deck_limit');

  if position('v_golden_count' in v_definition) = 0
    or position('''isMonochrome''' in v_definition) = 0
    or position(v_marker in v_definition) = 0 then
    raise exception 'Could not safely update finish handling in bf_complex_match_bot_cards';
  end if;
  execute v_definition;
end;
$patch$;

notify pgrst, 'reload schema';
commit;
