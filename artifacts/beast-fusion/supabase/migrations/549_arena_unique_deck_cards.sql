begin;

create or replace function public.bf_assert_unique_arena_deck_cards(p_card_ids uuid[])
returns void
language plpgsql
immutable
set search_path=public,pg_temp
as $$
declare
  v_duplicate_id uuid;
begin
  select slot.card_id into v_duplicate_id
  from unnest(p_card_ids) as slot(card_id)
  group by slot.card_id
  having count(*)>1
  limit 1;
  if found then
    raise exception 'Battle Arena decks must use distinct cards. Extra copies remain available for Fusion.';
  end if;
end
$$;
revoke all on function public.bf_assert_unique_arena_deck_cards(uuid[]) from public,anon,authenticated;

-- Keep existing saved rosters untouched; enforce uniqueness only when a player
-- saves a replacement or attempts to use the roster in a match.
do $migration$
declare
  v_definition text;
  v_anchor text;
begin
  v_definition:=pg_get_functiondef('public.validate_deck_cards()'::regprocedure);
  if position('bf_assert_unique_arena_deck_cards(new.card_ids)' in v_definition)=0 then
    v_anchor:='if cardinality(new.card_ids) <> 12 then raise exception ''A deck must contain exactly 12 cards''; end if;';
    if position(v_anchor in v_definition)=0 then
      raise exception 'Unique Arena deck migration: saved-deck validation anchor changed';
    end if;
    v_definition:=replace(v_definition,v_anchor,
      v_anchor||chr(10)||'   perform public.bf_assert_unique_arena_deck_cards(new.card_ids);');
    execute v_definition;
  end if;

  v_definition:=pg_get_functiondef('public.bf_deck(uuid,uuid)'::regprocedure);
  if position('bf_assert_unique_arena_deck_cards(d.card_ids)' in v_definition)=0 then
    v_anchor:='if d.id is null or cardinality(d.card_ids)<>12 then raise exception ''Choose an owned deck with exactly 12 cards''; end if;';
    if position(v_anchor in v_definition)=0 then
      raise exception 'Unique Arena deck migration: match-start deck validation anchor changed';
    end if;
    v_definition:=replace(v_definition,v_anchor,
      v_anchor||chr(10)||'  perform public.bf_assert_unique_arena_deck_cards(d.card_ids);');
    execute v_definition;
  end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
