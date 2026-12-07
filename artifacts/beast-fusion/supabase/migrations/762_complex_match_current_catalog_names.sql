begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old_name text := $old$
      'name', coalesce(nullif(c.shared_name, ''), c.name)
        || case when variant.id is not null then ' · ' || variant.label else '' end,
$old$;
  v_new_name text := $new$
      'name', coalesce(
        case when c.category = 'Animal' then current_animal.name end,
        nullif(c.shared_name, ''),
        c.name
      ) || case when variant.id is not null then ' · ' || variant.label else '' end,
$new$;
  v_old_join text := 'left join public.bf_variant_equips equipped';
  v_new_join text := $new$
left join public.bf_active_animal_catalog current_animal
      on current_animal.id = c.source_catalog_id
    left join public.bf_variant_equips equipped
$new$;
  v_count integer;
begin
  v_definition := pg_get_functiondef(
    'public.bf_complex_match_visible_appearances(uuid,uuid,uuid[])'::regprocedure
  );

  if position('current_animal.name' in v_definition) = 0 then
    v_count := (length(v_definition) - length(replace(v_definition, v_old_name, '')))
      / length(v_old_name);
    if v_count <> 1 then
      raise exception 'Could not safely update Complex Mode animal card names.';
    end if;
    v_definition := replace(v_definition, v_old_name, v_new_name);

    v_count := (length(v_definition) - length(replace(v_definition, v_old_join, '')))
      / length(v_old_join);
    if v_count <> 1 then
      raise exception 'Could not safely join the current animal catalog to match appearances.';
    end if;
    v_definition := replace(v_definition, v_old_join, v_new_join);
    execute v_definition;
  end if;

  if position('current_animal.name' in v_definition) = 0
    or position('bf_active_animal_catalog current_animal' in v_definition) = 0 then
    raise exception 'Current animal catalog names were not added to Complex Mode appearances.';
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
