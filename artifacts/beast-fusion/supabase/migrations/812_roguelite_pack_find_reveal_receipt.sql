begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $roguelite_pack_find_reveal_receipt_812$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite event resolver was not found.';
  end if;

  if strpos(v_definition,'roguelite_pack_find_opening_receipt_812')=0 then
    v_old:='category text; element_filter text; card_id uuid; blocked_relic_id text; counter integer; rarity_pick text; rarity_roll double precision;';
    v_new:=v_old||' pack_card_ids uuid[]:=''{}''::uuid[]; pack_cards jsonb;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely add the pack-find receipt variables.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,card_id) where id=p_run;'
      ||chr(10)||'        end if;'||chr(10)||'        item_id:=null;';
    v_new:='update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,card_id) where id=p_run;'
      ||chr(10)||'          pack_card_ids:=array_append(pack_card_ids,card_id);'
      ||chr(10)||'        end if;'||chr(10)||'        item_id:=null;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely capture the cards granted by a pack-find event.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='if selected.event_id=''nonexclusive_card'' and card_id is not null then';
    v_new:='-- roguelite_pack_find_opening_receipt_812: persist the exact granted pack cards.'
      ||chr(10)||'if selected.event_id=''pack'' then'
      ||chr(10)||'  select coalesce(jsonb_agg(jsonb_build_object('
      ||'''id'',pack_card_row.id,''name'',pack_card_row.name,''rarity'',pack_card_row.rarity,'
      ||'''power'',pack_card_row.power,''elements'',to_jsonb(array_remove(array[pack_card_row.element,'
      ||'pack_card_row.secondary_element,pack_card_row.tertiary_element],null)),'
      ||'''secondary_element'',pack_card_row.secondary_element,''tertiary_element'',pack_card_row.tertiary_element,'
      ||'''category'',pack_card_row.category,''copies'',pack_card_row.copies,'
      ||'''is_golden'',coalesce(pack_card_row.is_golden,false),'
      ||'''is_monochrome'',coalesce(pack_card_row.is_monochrome,false),'
      ||'''crop_x'',pack_card_row.crop_x,''crop_y'',pack_card_row.crop_y,'
      ||'''description'',pack_card_row.description,''recipe'',pack_card_row.recipe,'
      ||'''created_at'',pack_card_row.created_at,''species'',pack_card_row.species,'
      ||'''art_seed'',pack_card_row.art_seed,''complex_ability_id'','
      ||'coalesce(pack_card_row.complex_ability_id,source_catalog.complex_ability_id),'
      ||'''image_path'',case when pack_card_row.shared_image_path like ''shared:%'' '
      ||'then pack_card_row.shared_image_path when pack_card_row.shared_image_path is not null '
      ||'then ''shared:''||pack_card_row.shared_image_path else pack_card_row.image_path end,'
      ||'''run_copies'',1,''run_modifier'',''{}''::jsonb)'
      ||' order by granted.ordinal),''[]''::jsonb)'
      ||chr(10)||'  into pack_cards'
      ||chr(10)||'  from unnest(pack_card_ids) with ordinality as granted(card_id,ordinal)'
      ||chr(10)||'  join public.cards pack_card_row on pack_card_row.id=granted.card_id'
      ||chr(10)||'  left join public.bf_animal_catalog source_catalog on source_catalog.id=pack_card_row.source_catalog_id;'
      ||chr(10)||'  v_event_payload:=v_event_payload||jsonb_build_object(''pack_reward'',jsonb_build_object('
      ||'''name'',element_filter||'' Pack'',''kind'',''pack'',''visual_id'',lower(element_filter)||''_pack'','
      ||'''cards'',coalesce(pack_cards,''[]''::jsonb)));'
      ||chr(10)||'end if;'
      ||chr(10)||v_old;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely attach the pack-find receipt to the saved event.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    execute v_definition;
  end if;
end
$roguelite_pack_find_reveal_receipt_812$;

notify pgrst,'reload schema';
commit;
