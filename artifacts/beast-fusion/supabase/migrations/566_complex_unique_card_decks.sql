begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Keep saved Complex Mode decks to one entry per unique owned card, even when
-- the collection grants multiple copies of that card.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_complex_deck_save(uuid,text,uuid[])'::regprocedure);
  marker constant text := 'bf_unique_complex_deck_card_ids';
  anchor constant text := '  if exists (' || chr(10)
    || '    select 1' || chr(10)
    || '    from unnest(p_card_ids) selected(card_id)' || chr(10)
    || '    group by selected.card_id' || chr(10)
    || '    having count(*) > coalesce((';
  addition constant text := $insert$  -- bf_unique_complex_deck_card_ids
  if exists (
    select 1
    from unnest(p_card_ids) selected(card_id)
    group by selected.card_id
    having count(*) > 1
  ) then
    raise exception 'A Complex Mode deck cannot contain duplicate cards';
  end if;

$insert$;
begin
  if position(marker in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Could not find the verified duplicate-card check point in bf_complex_deck_save';
  end if;
  execute replace(definition, anchor, addition || anchor);
end;
$patch$;

-- Old rows inserted before this rule are rejected before being used to create a match.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_complex_match_deck_cards(uuid,uuid)'::regprocedure);
  marker constant text := 'bf_unique_complex_deck_card_ids';
  anchor constant text := '  select jsonb_agg(jsonb_build_object(';
  addition constant text := $insert$  -- bf_unique_complex_deck_card_ids
  if exists (
    select 1
    from public.bf_complex_decks d
    cross join lateral unnest(d.card_ids) selected(card_id)
    where d.id = p_deck and d.owner_id = p_user
    group by selected.card_id
    having count(*) > 1
  ) then
    raise exception 'This saved deck contains duplicate cards. Rebuild it before playing.';
  end if;

$insert$;
begin
  if position(marker in definition) > 0 then return; end if;
  if position(anchor in definition) = 0 then
    raise exception 'Could not find the verified duplicate-card check point in bf_complex_match_deck_cards';
  end if;
  execute replace(definition, anchor, addition || anchor);
end;
$patch$;

notify pgrst, 'reload schema';
commit;
