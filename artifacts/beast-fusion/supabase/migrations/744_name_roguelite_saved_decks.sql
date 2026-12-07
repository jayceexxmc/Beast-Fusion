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
  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure
  );

  if position('elsif p_action=''rename_deck'' then' in v_definition)>0 then
    return;
  end if;

  v_old:=$old$p_action not in ('buy_shop_item','save_relic','upgrade_card','edit_deck','create_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$old$;
  v_new:=$new$p_action not in ('buy_shop_item','save_relic','upgrade_card','edit_deck','create_deck','rename_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Could not safely add the Roguelite deck rename action.';
  end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck','buy_shop_item')
    and not (p_action='choose_event' and r.event->>'id'='quiet_return_relic')$old$;
  v_new:=$new$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck','buy_shop_item','rename_deck')
    and not (p_action='choose_event' and r.event->>'id'='quiet_return_relic')$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Could not safely allow naming decks before a Roguelite retry.';
  end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$  elsif p_action='set_main_deck' then$old$;
  v_new:=$new$  elsif p_action='rename_deck' then
    deck_preset_id:=nullif(btrim(p_payload->>'deck_id'),'');
    deck_name:=btrim(coalesce(p_payload->>'name',''));
    if deck_preset_id is null then raise exception 'Choose one of your saved run decks.'; end if;
    if deck_name='' then raise exception 'Enter a name for this deck.'; end if;
    if char_length(deck_name)>40 then raise exception 'Deck names can be up to 40 characters.'; end if;
    if not exists(
      select 1 from jsonb_array_elements(coalesce(r.saved_decks,'[]'::jsonb)) as saved(preset)
      where saved.preset->>'id'=deck_preset_id
    ) then raise exception 'Choose one of your saved run decks.'; end if;
    select jsonb_agg(
      case when saved.preset->>'id'=deck_preset_id
        then jsonb_set(saved.preset,'{name}',to_jsonb(deck_name),true)
        else saved.preset end
      order by saved.ordinal
    ) into deck_presets
    from jsonb_array_elements(coalesce(r.saved_decks,'[]'::jsonb))
      with ordinality as saved(preset,ordinal);
    update public.bf_complex_roguelite_runs
      set saved_decks=deck_presets,updated_at=clock_timestamp()
      where id=r.id;

  elsif p_action='set_main_deck' then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then
    raise exception 'Could not safely add the saved-deck rename operation.';
  end if;
  v_definition:=replace(v_definition,v_old,v_new);

  execute v_definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
