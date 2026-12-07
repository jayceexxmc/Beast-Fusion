begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.bf_fakimal_catalog
  add column if not exists secondary_element text,
  add column if not exists tertiary_element text;

alter table public.bf_fakimal_catalog
  drop constraint if exists bf_fakimal_secondary_element_valid,
  drop constraint if exists bf_fakimal_tertiary_element_valid,
  add constraint bf_fakimal_secondary_element_valid check (
    secondary_element is null
    or (
      secondary_element = any (array['Air','Water','Earth'])
      and secondary_element <> element
    )
  ),
  add constraint bf_fakimal_tertiary_element_valid check (
    tertiary_element is null
    or (
      secondary_element is not null
      and tertiary_element = any (array['Air','Water','Earth'])
      and tertiary_element <> element
      and tertiary_element <> secondary_element
    )
  );

alter table public.cards
  drop constraint if exists bf_secondary_element_valid,
  add constraint bf_secondary_element_valid check (
    secondary_element is null
    or (
      secondary_element = any (array['Air','Water','Earth'])
      and secondary_element <> element
      and (
        category in ('Fusion','Fakimal')
        or standalone_variant_id is not null
        or coalesce(image_path like 'shared:custom-cards/%', false)
      )
    )
  );

alter table public.cards
  drop constraint if exists bf_fakimal_tertiary_element_valid,
  add constraint bf_fakimal_tertiary_element_valid check (
    category <> 'Fakimal'
    or tertiary_element is null
    or (
      secondary_element is not null
      and
      tertiary_element = any (array['Air','Water','Earth'])
      and tertiary_element <> element
      and tertiary_element <> secondary_element
    )
  );

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition := pg_get_functiondef('public.bf_complex_card_ability_apply()'::regprocedure);

  v_old := '  v_rarity text;';
  v_new := '  v_rarity text;
  v_secondary_element text;
  v_tertiary_element text;';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal card sync declarations changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'select f.id, f.name, f.element, f.power, f.rarity, f.complex_ability_id';
  v_new := 'select f.id, f.name, f.element, f.power, f.rarity, f.secondary_element, f.tertiary_element, f.complex_ability_id';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 2 then
    raise exception 'Fakimal catalog lookups changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'into v_catalog_id, v_name, v_element, v_power, v_rarity, v_ability';
  v_new := 'into v_catalog_id, v_name, v_element, v_power, v_rarity, v_secondary_element, v_tertiary_element, v_ability';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 2 then
    raise exception 'Fakimal catalog lookup targets changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '    new.rarity := v_rarity;
    new.complex_ability_id := v_ability;';
  v_new := '    new.rarity := v_rarity;
    new.secondary_element := v_secondary_element;
    new.tertiary_element := v_tertiary_element;
    new.complex_ability_id := v_ability;';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal card assignment changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  if position('v_secondary_element' in v_definition) = 0
    or position('new.tertiary_element := v_tertiary_element' in v_definition) = 0 then
    raise exception 'Could not safely add catalog elements to Fakimal cards';
  end if;
  execute v_definition;
end
$migration$;

drop trigger if exists bf_complex_card_ability_apply on public.cards;
create trigger bf_complex_card_ability_apply
before insert or update of category, name, element, secondary_element, tertiary_element,
  power, rarity, copies, source_catalog_id, recipe, discovery_identity,
  fakimal_catalog_id, complex_ability_id
on public.cards
for each row execute function public.bf_complex_card_ability_apply();

do $migration$
declare
  v_definition text;
  v_old text := 'if new.category<>''Fusion'' then
  if new.tertiary_element is not null then raise exception ''Triple elements require a fusion or authorized prize variant'';end if;
  return new;
 end if;';
  v_new text := 'if new.category=''Fakimal'' then return new;end if;
 if new.category<>''Fusion'' then
  if new.tertiary_element is not null then raise exception ''Triple elements require a fusion or authorized prize variant'';end if;
  return new;
 end if;';
begin
  v_definition := pg_get_functiondef('public.bf_protect_triple_write()'::regprocedure);
  if position('new.category=''Fakimal'' then return new' in v_definition) = 0 then
    if position(v_old in v_definition) = 0 then
      raise exception 'Triple-element write protection changed; inspect before allowing Fakimal elements';
    end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end
$migration$;

create or replace function public.bf_card_matches(p_card jsonb, p_biome text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $function$
  select coalesce(
    p_card->>'element' = p_biome
    or p_card->>'secondary_element' = p_biome
    or p_card->>'tertiary_element' = p_biome,
    false
  )
$function$;

do $migration$
declare
  v_definition text;
  v_old text := 'if new.category<>''Fusion'' then';
  v_new text := 'if new.category=''Fakimal'' then return new;end if;
 if new.category<>''Fusion'' then';
  v_count integer;
begin
  v_definition := pg_get_functiondef('public.bf_fusion_traits()'::regprocedure);
  if position('new.category=''Fakimal'' then return new' in v_definition) = 0 then
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Fusion trait guard changed; inspect before allowing Fakimal elements';
    end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end
$migration$;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition := pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_old := '  v_element text;';
  v_new := '  v_element text;
  v_secondary_element text;
  v_tertiary_element text;';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal admin RPC declarations changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'f.element, f.power, f.rarity, f.complex_ability_id, f.image_path';
  v_new := 'f.element, f.secondary_element, f.tertiary_element, f.power, f.rarity, f.complex_ability_id, f.image_path';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal admin list projection changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '    v_element := p_payload->>''element'';';
  v_new := '    v_element := p_payload->>''element'';
    v_secondary_element := nullif(btrim(p_payload->>''secondary_element''), '''');
    v_tertiary_element := nullif(btrim(p_payload->>''tertiary_element''), '''');';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal create element inputs changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '      or v_request is null
      or not exists (select 1 from public.bf_complex_ability_catalog where id = v_ability) then';
  v_new := '      or v_request is null
      or v_element is null
      or (v_secondary_element is not null and (
        v_secondary_element not in (''Air'', ''Water'', ''Earth'')
        or v_secondary_element = v_element
      ))
      or (v_tertiary_element is not null and (
        v_secondary_element is null
        or v_tertiary_element not in (''Air'', ''Water'', ''Earth'')
        or v_tertiary_element = v_element
        or v_tertiary_element = v_secondary_element
      ))
      or not exists (select 1 from public.bf_complex_ability_catalog where id = v_ability) then';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal create validation changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'or v.rarity <> v_rarity or v.complex_ability_id <> v_ability then';
  v_new := 'or v.rarity <> v_rarity or v.complex_ability_id <> v_ability
        or v.secondary_element is distinct from v_secondary_element
        or v.tertiary_element is distinct from v_tertiary_element then';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal create retry validation changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'insert into public.bf_fakimal_catalog(name, element, power, rarity, complex_ability_id, created_by, create_request)
      values (v_name, v_element, v_power, v_rarity, v_ability, auth.uid(), v_request)';
  v_new := 'insert into public.bf_fakimal_catalog(name, element, secondary_element, tertiary_element, power, rarity, complex_ability_id, created_by, create_request)
      values (v_name, v_element, v_secondary_element, v_tertiary_element, v_power, v_rarity, v_ability, auth.uid(), v_request)';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal create insert changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '    v_element := case when p_payload ? ''element'' then p_payload->>''element'' else v.element end;';
  v_new := '    v_element := case when p_payload ? ''element'' then p_payload->>''element'' else v.element end;
    v_secondary_element := case when p_payload ? ''secondary_element''
      then nullif(btrim(p_payload->>''secondary_element''), '''') else v.secondary_element end;
    v_tertiary_element := case when p_payload ? ''tertiary_element''
      then nullif(btrim(p_payload->>''tertiary_element''), '''') else v.tertiary_element end;';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal update element inputs changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := '      or v_rarity not in (''common'', ''uncommon'', ''rare'', ''epic'', ''legendary'', ''mythical'', ''one_of_one'')
      or not exists (select 1 from public.bf_complex_ability_catalog where id = v_ability) then';
  v_new := '      or v_rarity not in (''common'', ''uncommon'', ''rare'', ''epic'', ''legendary'', ''mythical'', ''one_of_one'')
      or v_element is null
      or (v_secondary_element is not null and (
        v_secondary_element not in (''Air'', ''Water'', ''Earth'')
        or v_secondary_element = v_element
      ))
      or (v_tertiary_element is not null and (
        v_secondary_element is null
        or v_tertiary_element not in (''Air'', ''Water'', ''Earth'')
        or v_tertiary_element = v_element
        or v_tertiary_element = v_secondary_element
      ))
      or not exists (select 1 from public.bf_complex_ability_catalog where id = v_ability) then';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal update validation changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'set name = v_name, element = v_element, power = v_power, rarity = v_rarity,';
  v_new := 'set name = v_name, element = v_element, secondary_element = v_secondary_element,
          tertiary_element = v_tertiary_element, power = v_power, rarity = v_rarity,';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal catalog update assignment changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'set name = v.name, element = v.element, power = v.power, rarity = v.rarity,';
  v_new := 'set name = v.name, element = v.element, secondary_element = v.secondary_element,
          tertiary_element = v.tertiary_element, power = v.power, rarity = v.rarity,';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal owned-card sync changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  v_old := 'or power is distinct from v.power or rarity is distinct from v.rarity
          or complex_ability_id is distinct from v.complex_ability_id)';
  v_new := 'or secondary_element is distinct from v.secondary_element
          or tertiary_element is distinct from v.tertiary_element
          or power is distinct from v.power or rarity is distinct from v.rarity
          or complex_ability_id is distinct from v.complex_ability_id)';
  v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
  if v_count <> 1 then
    raise exception 'Fakimal owned-card sync condition changed; inspect before adding multi-element support';
  end if;
  v_definition := replace(v_definition, v_old, v_new);

  if position('f.secondary_element, f.tertiary_element' in v_definition) = 0
    or position('v.secondary_element is distinct from v_secondary_element' in v_definition) = 0
    or position('set name = v.name, element = v.element, secondary_element = v.secondary_element' in v_definition) = 0 then
    raise exception 'Could not safely extend the Fakimal admin RPC with multiple elements';
  end if;
  execute v_definition;
end
$migration$;

notify pgrst, 'reload schema';
commit;
