begin;
set local lock_timeout='5s';

do $patch_fusion_candidates$
declare
  definition text := pg_get_functiondef('public.bf_crate_fusion_candidates(uuid,text,boolean)'::regprocedure);
  new_pool_filter text := '      and (' || chr(10)
    || '        not (select art_only from public.bf_catalog_presentation where singleton)' || chr(10)
    || '        or nullif(trim(art.image_path), '''') is not null' || chr(10)
    || '      )';
  duplicate_pool_filter text := '    and (' || chr(10)
    || '      not (select art_only from public.bf_catalog_presentation where singleton)' || chr(10)
    || '      or nullif(trim(art.image_path), '''') is not null' || chr(10)
    || '    )';
begin
  if position('art_only from public.bf_catalog_presentation' in definition) > 0 then
    if position(new_pool_filter in definition) = 0
      or position(duplicate_pool_filter in definition) = 0 then
      raise exception 'Fusion candidate artwork filters changed; review before patching';
    end if;
    definition := replace(definition,new_pool_filter,'');
    definition := replace(definition,duplicate_pool_filter,'');
  end if;
  execute definition;
end;
$patch_fusion_candidates$;

do $patch_fusion_config$
declare
  definition text := pg_get_functiondef('public.bf_crate_config_before_dual_art_356(text)'::regprocedure);
  old_ready text := $old$ready :=
    unowned >= c.guaranteed_new_cards
    and capacity >= c.guaranteed_duplicate_cards
    and total_capacity >= c.card_count
    and not starter_only;$old$;
  new_ready text := $new$ready :=
    (fusion_only or unowned >= c.guaranteed_new_cards)
    and capacity >= c.guaranteed_duplicate_cards
    and total_capacity >= c.card_count
    and not starter_only;$new$;
  old_new_card_reason text := 'when unowned < c.guaranteed_new_cards then';
  new_new_card_reason text := 'when not fusion_only and unowned < c.guaranteed_new_cards then';
  old_catalog_filter text := $old$        and (
          not (select art_only from public.bf_catalog_presentation where singleton)
          or nullif(trim(art.image_path), '') is not null
        )$old$;
  old_new_card_count text := $old$'guaranteed_new_cards', c.guaranteed_new_cards,$old$;
  new_new_card_count text := $new$'guaranteed_new_cards', case when fusion_only then least(c.guaranteed_new_cards, unowned) else c.guaranteed_new_cards end,$new$;
begin
  if position(new_ready in definition)=0 then
    if position(old_ready in definition)=0 then raise exception 'Fusion crate availability expression changed'; end if;
    definition:=replace(definition,old_ready,new_ready);
  end if;
  if position(new_new_card_reason in definition)=0 then
    if position(old_new_card_reason in definition)=0 then raise exception 'Crate availability message changed'; end if;
    definition:=replace(definition,old_new_card_reason,new_new_card_reason);
  end if;
  if position(old_catalog_filter in definition)>0 then
    definition:=replace(definition,old_catalog_filter,'');
  elsif position('art_only from public.bf_catalog_presentation' in definition)>0 then
    raise exception 'Fusion catalog artwork filter changed; review before patching';
  end if;
  if position(new_new_card_count in definition)=0 then
    if position(old_new_card_count in definition)=0 then raise exception 'Crate new-card display expression changed'; end if;
    definition:=replace(definition,old_new_card_count,new_new_card_count);
  end if;
  execute definition;
end;
$patch_fusion_config$;

notify pgrst,'reload schema';
commit;
