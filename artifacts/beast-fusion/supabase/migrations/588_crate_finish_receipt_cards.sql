begin;
set local lock_timeout = '5s';

do $migration$
declare
  definition text;
  anchor text;
  replacement text;
  anchor_pos integer;
begin
  definition := pg_get_functiondef('public.bf_apply_golden_card_pull()'::regprocedure);
  if position('bf.crate_card_finish' in definition) = 0 then
    anchor := '  if tg_op=''INSERT'' then';
    anchor_pos := strpos(definition, anchor);
    if anchor_pos = 0
      or position('  perform set_config(''bf.golden_roll_internal'',previous_internal,true);' in definition) = 0 then
      raise exception 'Could not safely patch the live card-finish trigger';
    end if;
    definition := overlay(
      definition placing
        '  perform set_config(''bf.crate_card_finish'','''',true);' || chr(10) || anchor
      from anchor_pos for char_length(anchor)
    );
    definition := replace(
      definition,
      '  perform set_config(''bf.golden_roll_internal'',previous_internal,true);',
      '  perform set_config(''bf.golden_roll_internal'',previous_internal,true);' || chr(10) ||
      '  perform set_config(''bf.crate_card_finish'',case when golden>0 then ''golden'' when monochrome>0 then ''monochrome'' else '''' end,true);'
    );
    execute definition;
  end if;

  definition := pg_get_functiondef('public.bf_grant_crate_cards(uuid,text)'::regprocedure);
  if position('bf.crate_card_finish' in definition) = 0 then
    if position('use_rarity_chances boolean;' in definition) = 0
      or position('for i in 1..(cfg->>''card_count'')::integer loop' in definition) = 0
      or position('result:=result||jsonb_build_array(to_jsonb(owned));' in definition) = 0 then
      raise exception 'Could not safely patch the live crate card grant function';
    end if;
    definition := replace(
      definition,
      'use_rarity_chances boolean;',
      'use_rarity_chances boolean;' || chr(10) ||
      'finish_kind text;' || chr(10) ||
      'finished_card public.cards;'
    );
    definition := replace(
      definition,
      'for i in 1..(cfg->>''card_count'')::integer loop',
      'for i in 1..(cfg->>''card_count'')::integer loop' || chr(10) ||
      '  perform set_config(''bf.crate_card_finish'','''',true);'
    );
    replacement :=
      '  finish_kind:=coalesce(current_setting(''bf.crate_card_finish'',true),'''');' || chr(10) ||
      '  if finish_kind in (''golden'',''monochrome'') then' || chr(10) ||
      '   if owned.source_catalog_id is not null then' || chr(10) ||
      '    select * into finished_card from public.cards c where c.owner_id=p_user and c.source_catalog_id=owned.source_catalog_id and c.is_golden=(finish_kind=''golden'') and c.is_monochrome=(finish_kind=''monochrome'') and c.copies>0 limit 1;' || chr(10) ||
      '   else' || chr(10) ||
      '    select * into finished_card from public.cards c where c.owner_id=p_user and c.source_catalog_id is null and c.category=owned.category and c.name=owned.name and c.discovery_identity is not distinct from owned.discovery_identity and c.image_path is not distinct from owned.image_path and c.recipe is not distinct from owned.recipe and c.is_golden=(finish_kind=''golden'') and c.is_monochrome=(finish_kind=''monochrome'') and c.copies>0 limit 1;' || chr(10) ||
      '   end if;' || chr(10) ||
      '   if found then owned:=finished_card; end if;' || chr(10) ||
      '  end if;' || chr(10) ||
      '  result:=result||jsonb_build_array(to_jsonb(owned));';
    definition := replace(
      definition,
      'result:=result||jsonb_build_array(to_jsonb(owned));',
      replacement
    );
    execute definition;
  end if;

  definition := pg_get_functiondef('public.bf_crate_bonus_copy()'::regprocedure);
  if position('bf.crate_card_finish' in definition) = 0 then
    if position('declare c public.cards;cfg jsonb;' in definition) = 0
      or position('update public.cards set copies=copies+1 where id=c.id returning * into c;' in definition) = 0
      or position('update public.bf_crate_openings set cards=cards||jsonb_build_array(to_jsonb(c)),bonus_copy_card_id=c.id where id=new.id;' in definition) = 0 then
      raise exception 'Could not safely patch the live crate bonus-copy trigger';
    end if;
    definition := replace(
      definition,
      'declare c public.cards;cfg jsonb;',
      'declare c public.cards;cfg jsonb;finish_kind text;finished_card public.cards;'
    );
    definition := replace(
      definition,
      'update public.cards set copies=copies+1 where id=c.id returning * into c;',
      'perform set_config(''bf.crate_card_finish'','''',true);' || chr(10) ||
      '   update public.cards set copies=copies+1 where id=c.id returning * into c;' || chr(10) ||
      '   finish_kind:=coalesce(current_setting(''bf.crate_card_finish'',true),'''');' || chr(10) ||
      '   if finish_kind in (''golden'',''monochrome'') then' || chr(10) ||
      '    if c.source_catalog_id is not null then' || chr(10) ||
      '     select * into finished_card from public.cards item where item.owner_id=new.user_id and item.source_catalog_id=c.source_catalog_id and item.is_golden=(finish_kind=''golden'') and item.is_monochrome=(finish_kind=''monochrome'') and item.copies>0 limit 1;' || chr(10) ||
      '    else' || chr(10) ||
      '     select * into finished_card from public.cards item where item.owner_id=new.user_id and item.source_catalog_id is null and item.category=c.category and item.name=c.name and item.discovery_identity is not distinct from c.discovery_identity and item.image_path is not distinct from c.image_path and item.recipe is not distinct from c.recipe and item.is_golden=(finish_kind=''golden'') and item.is_monochrome=(finish_kind=''monochrome'') and item.copies>0 limit 1;' || chr(10) ||
      '    end if;' || chr(10) ||
      '    if found then c:=finished_card; end if;' || chr(10) ||
      '   end if;'
    );
    execute definition;
  end if;

  definition := pg_get_functiondef('public.bf_preload_next_purchased_crate(text)'::regprocedure);
  if position('finish_card_ids' in definition) = 0 then
    anchor := '    ''queued'', queued + 1,';
    if strpos(definition, anchor) = 0 then
      raise exception 'Could not safely add finish IDs to the purchased-crate preload response';
    end if;
    definition := replace(
      definition,
      anchor,
      anchor || chr(10) ||
      '    ''finish_card_ids'', coalesce((' || chr(10) ||
      '      select jsonb_agg(card->>''id'')' || chr(10) ||
      '      from jsonb_array_elements(coalesce(opening->''cards'',''[]''::jsonb)) card' || chr(10) ||
      '      where coalesce((card->>''is_golden'')::boolean,false)' || chr(10) ||
      '         or coalesce((card->>''is_monochrome'')::boolean,false)' || chr(10) ||
      '    ), ''[]''::jsonb),'
    );
    execute definition;
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
