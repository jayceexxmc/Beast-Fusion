begin;
set local lock_timeout = '5s';

alter table public.bf_complex_ability_catalog
  add column if not exists fakimal_only boolean not null default false;

insert into public.bf_complex_ability_catalog(id, name, description, deck_limit, lane_limit, sort_order, fakimal_only)
select 'freeze',
  'Freeze',
  'On reveal, freeze a random enemy card in this lane until the match ends. Frozen cards cannot move, be destroyed, or gain or lose Power. If no enemy card is present, this ability has no effect.',
  null,
  null,
  coalesce(max(sort_order), 0) + 1,
  true
from public.bf_complex_ability_catalog
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  deck_limit = excluded.deck_limit,
  lane_limit = excluded.lane_limit,
  fakimal_only = true;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  select pg_get_functiondef('public.bf_complex_animal_ability(text,text,text)'::regprocedure)
    into v_definition;
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    '  where id not in (',
    '  where not fakimal_only
    and id not in ('
  );
  if v_definition = v_before then
    raise exception 'Could not exclude Fakimal-only abilities from animal ability assignment';
  end if;
  execute v_definition;
end;
$migration$;

alter table public.bf_fakimal_catalog
  add column if not exists complex_ability_id text
  references public.bf_complex_ability_catalog(id);

update public.bf_fakimal_catalog
set complex_ability_id = 'freeze'
where lower(btrim(name)) = 'isciago';

do $migration$
declare
  v_fakimal record;
  v_ability text;
begin
  for v_fakimal in
    select f.id, f.name
    from public.bf_fakimal_catalog f
    where f.complex_ability_id is null
    order by f.created_at, f.id
  loop
    select ability.id into v_ability
    from public.bf_complex_ability_catalog ability
    where not ability.fakimal_only
      and not exists (
        select 1 from public.bf_fakimal_catalog used
        where used.complex_ability_id = ability.id
      )
    order by md5(lower(v_fakimal.name) || ':' || ability.id), ability.sort_order
    limit 1;
    if v_ability is null then
      raise exception 'No unused Complex Mode ability remains for Fakimal %', v_fakimal.name;
    end if;
    update public.bf_fakimal_catalog
    set complex_ability_id = v_ability
    where id = v_fakimal.id;
  end loop;
end;
$migration$;

alter table public.bf_fakimal_catalog
  alter column complex_ability_id set not null;

create unique index if not exists bf_fakimal_catalog_unique_complex_ability
  on public.bf_fakimal_catalog (complex_ability_id);

alter table public.cards
  add column if not exists fakimal_catalog_id uuid
  references public.bf_fakimal_catalog(id) on delete restrict;

do $migration$
begin
  if exists (
    select 1 from public.cards c
    where c.category = 'Fakimal'
      and c.fakimal_catalog_id is null
      and not exists (
        select 1 from public.bf_fakimal_catalog f
        where lower(btrim(f.name)) = lower(btrim(c.name))
          and f.element = c.element
      )
  ) then
    raise exception 'Existing Fakimal cards need a matching admin catalog entry before this migration can continue';
  end if;
end;
$migration$;

update public.cards c
set fakimal_catalog_id = f.id
from public.bf_fakimal_catalog f
where c.category = 'Fakimal'
  and c.fakimal_catalog_id is null
  and lower(btrim(f.name)) = lower(btrim(c.name))
  and f.element = c.element;

do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.cards'::regclass
      and conname = 'cards_fakimal_catalog_identity'
  ) then
    alter table public.cards
      add constraint cards_fakimal_catalog_identity
      check ((category = 'Fakimal') = (fakimal_catalog_id is not null));
  end if;
end;
$migration$;

create unique index if not exists cards_fakimal_one_of_one_catalog
  on public.cards (fakimal_catalog_id)
  where category = 'Fakimal' and rarity = 'one_of_one'
    and copies > 0 and fakimal_catalog_id is not null;

create or replace function public.bf_complex_card_ability_apply()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_ability text;
  v_identity text;
  v_choice text;
  v_catalog_id uuid;
  v_name text;
  v_element text;
  v_power integer;
  v_rarity text;
begin
  if tg_op = 'UPDATE'
    and new.complex_ability_id is distinct from old.complex_ability_id
    and new.category is not distinct from old.category
    and new.source_catalog_id is not distinct from old.source_catalog_id
    and new.recipe is not distinct from old.recipe
    and new.discovery_identity is not distinct from old.discovery_identity
    and new.fakimal_catalog_id is not distinct from old.fakimal_catalog_id
    and coalesce(current_setting('bf.complex_ability_migration', true), '') <> 'on' then
    raise exception 'Complex Mode abilities are fixed for each card';
  end if;

  if new.category = 'Fakimal' then
    if new.fakimal_catalog_id is null then
      select f.id, f.name, f.element, f.power, f.rarity, f.complex_ability_id
        into v_catalog_id, v_name, v_element, v_power, v_rarity, v_ability
      from public.bf_fakimal_catalog f
      where lower(btrim(f.name)) = lower(btrim(new.name))
        and f.element = new.element
      for share;
    else
      select f.id, f.name, f.element, f.power, f.rarity, f.complex_ability_id
        into v_catalog_id, v_name, v_element, v_power, v_rarity, v_ability
      from public.bf_fakimal_catalog f
      where f.id = new.fakimal_catalog_id
      for share;
    end if;
    if v_catalog_id is null or v_ability is null then
      raise exception 'Fakimal cards must match an admin catalog entry with a Complex Mode ability';
    end if;
    if v_rarity = 'one_of_one' and new.copies > 1 then
      raise exception 'A 1/1 Fakimal can have only one copy';
    end if;
    new.fakimal_catalog_id := v_catalog_id;
    new.name := v_name;
    new.element := v_element;
    new.power := v_power;
    new.rarity := v_rarity;
    new.complex_ability_id := v_ability;
    return new;
  elsif new.fakimal_catalog_id is not null then
    raise exception 'Only Fakimal cards can use a Fakimal catalog entry';
  end if;

  if new.category = 'Animal' then
    if new.source_catalog_id is not null then
      select complex_ability_id into v_ability
      from public.bf_animal_catalog where id = new.source_catalog_id;
    end if;
    new.complex_ability_id := coalesce(v_ability,
      public.bf_complex_animal_ability(new.name, coalesce(new.species, new.name), null));
    if exists (
      select 1 from public.bf_complex_ability_catalog
      where id = new.complex_ability_id and fakimal_only
    ) then
      raise exception 'This Complex Mode ability is reserved for Fakimals';
    end if;
    return new;
  end if;

  if new.category <> 'Fusion' then
    raise exception 'Complex Mode supports Animal, Fusion, and Fakimal cards only';
  end if;
  if new.recipe is null then
    raise exception 'A Fusion card needs its recipe before it can receive a Complex Mode ability';
  end if;

  v_identity := coalesce(new.discovery_identity, public.bf_recipe_identity(new.recipe));
  v_choice := nullif(current_setting('bf.complex_ability_choice', true), '');
  select ability_id into v_ability
  from public.bf_complex_fusion_ability_assignments
  where identity = v_identity
  for update;

  if v_ability is not null then
    if exists (
      select 1 from public.bf_complex_ability_catalog
      where id = v_ability and fakimal_only
    ) then
      raise exception 'This Complex Mode ability is reserved for Fakimals';
    end if;
    if v_choice is not null and v_choice <> v_ability then
      raise exception 'This fusion lineage already has a fixed Complex Mode ability';
    end if;
    new.complex_ability_id := v_ability;
    return new;
  end if;

  if v_choice is not null then
    if not exists (
      select 1 from public.bf_complex_ability_catalog
      where id = v_choice and not fakimal_only
    ) then
      raise exception 'Choose a valid Complex Mode ability';
    end if;
    v_ability := v_choice;
  else
    select id into v_ability
    from public.bf_complex_ability_catalog
    where not fakimal_only
    order by gen_random_uuid()
    limit 1;
  end if;
  insert into public.bf_complex_fusion_ability_assignments(identity, ability_id)
  values (v_identity, v_ability)
  on conflict (identity) do nothing;
  select ability_id into v_ability
  from public.bf_complex_fusion_ability_assignments
  where identity = v_identity;
  if v_choice is not null and v_choice <> v_ability then
    raise exception 'This fusion lineage already has a different fixed Complex Mode ability';
  end if;
  new.complex_ability_id := v_ability;
  return new;
end;
$function$;

revoke all on function public.bf_complex_card_ability_apply() from public, anon, authenticated;
drop trigger if exists bf_complex_card_ability_apply on public.cards;
create trigger bf_complex_card_ability_apply
before insert or update of category, name, element, power, rarity, copies, source_catalog_id,
  recipe, discovery_identity, fakimal_catalog_id, complex_ability_id
on public.cards
for each row execute function public.bf_complex_card_ability_apply();

do $migration$
declare
  v_definition text;
  v_before text;
begin
  select pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure)
    into v_definition;
  v_before := v_definition;
  v_definition := replace(v_definition, '  v_image_path text;', '  v_image_path text;
  v_ability text;');
  v_definition := replace(
    v_definition,
    'select f.id, f.name, f.element, f.power, f.rarity, f.image_path, f.created_at, f.updated_at',
    'select f.id, f.name, f.element, f.power, f.rarity, f.complex_ability_id, f.image_path, f.created_at, f.updated_at'
  );
  v_definition := replace(
    v_definition,
    '      ''total'', (select count(*) from public.bf_fakimal_catalog f where f.name ilike v_pattern escape ''\''),
      ''entries'', (',
    '      ''total'', (select count(*) from public.bf_fakimal_catalog f where f.name ilike v_pattern escape ''\''),
      ''used_ability_ids'', (select coalesce(jsonb_agg(f.complex_ability_id), ''[]''::jsonb) from public.bf_fakimal_catalog f),
      ''entries'', ('
  );
  v_definition := replace(v_definition, '    v_rarity := p_payload->>''rarity'';',
    '    v_rarity := p_payload->>''rarity'';
    v_ability := nullif(btrim(p_payload->>''complex_ability_id''), '''');');
  v_definition := replace(v_definition, '    or v_request is null then',
    '    or v_request is null
      or not exists (select 1 from public.bf_complex_ability_catalog where id = v_ability) then');
  v_definition := replace(v_definition, 'Enter a valid name, element, power, rarity, and request ID',
    'Enter a valid name, element, power, rarity, ability, and request ID');
  v_definition := replace(v_definition,
    'if v.name <> v_name or v.element <> v_element or v.power <> v_power or v.rarity <> v_rarity then',
    'if v.name <> v_name or v.element <> v_element or v.power <> v_power
        or v.rarity <> v_rarity or v.complex_ability_id <> v_ability then');
  v_definition := replace(v_definition,
    'insert into public.bf_fakimal_catalog(name, element, power, rarity, created_by, create_request)
      values (v_name, v_element, v_power, v_rarity, auth.uid(), v_request)',
    'if exists (select 1 from public.bf_fakimal_catalog where complex_ability_id = v_ability) then
      raise exception ''Each Fakimal must have its own unique Complex Mode ability'';
    end if;
    insert into public.bf_fakimal_catalog(name, element, power, rarity, complex_ability_id, created_by, create_request)
      values (v_name, v_element, v_power, v_rarity, v_ability, auth.uid(), v_request)');
  v_definition := replace(v_definition,
    '    v_rarity := case when p_payload ? ''rarity'' then p_payload->>''rarity'' else v.rarity end;',
    '    v_rarity := case when p_payload ? ''rarity'' then p_payload->>''rarity'' else v.rarity end;
    v_ability := case when p_payload ? ''complex_ability_id''
      then nullif(btrim(p_payload->>''complex_ability_id''), '''') else v.complex_ability_id end;');
  v_definition := replace(v_definition,
    '      or v_rarity not in (''common'', ''uncommon'', ''rare'', ''epic'', ''legendary'', ''mythical'', ''one_of_one'') then',
    '      or v_rarity not in (''common'', ''uncommon'', ''rare'', ''epic'', ''legendary'', ''mythical'', ''one_of_one'')
      or not exists (select 1 from public.bf_complex_ability_catalog where id = v_ability) then');
  v_definition := replace(v_definition, 'Enter valid Fakimal settings',
    'Enter valid Fakimal settings and Complex Mode ability');
  v_definition := replace(v_definition,
    '    update public.bf_fakimal_catalog
      set name = v_name, element = v_element, power = v_power, rarity = v_rarity,
          image_path = v_image_path, updated_at = clock_timestamp()
      where id = v_id returning * into v;
    return to_jsonb(v);',
    '    if exists (select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and id <> v_id) then
      raise exception ''Each Fakimal must have its own unique Complex Mode ability'';
    end if;
    if v_rarity = ''one_of_one'' and exists (
      select 1 from public.cards where fakimal_catalog_id = v_id and copies > 1
    ) then raise exception ''A 1/1 Fakimal can have only one copy''; end if;
    update public.bf_fakimal_catalog
      set name = v_name, element = v_element, power = v_power, rarity = v_rarity,
          complex_ability_id = v_ability, image_path = v_image_path, updated_at = clock_timestamp()
      where id = v_id returning * into v;
    perform set_config(''bf.complex_ability_migration'', ''on'', true);
    update public.cards
      set name = v.name, element = v.element, power = v.power, rarity = v.rarity,
          complex_ability_id = v.complex_ability_id
      where fakimal_catalog_id = v.id
        and (name is distinct from v.name or element is distinct from v.element
          or power is distinct from v.power or rarity is distinct from v.rarity
          or complex_ability_id is distinct from v.complex_ability_id);
    return to_jsonb(v);');

  if v_definition = v_before
    or position('v_ability text;' in v_definition) = 0
    or position('f.complex_ability_id, f.image_path' in v_definition) = 0
    or position('used_ability_ids' in v_definition) = 0
    or position('Each Fakimal must have its own unique Complex Mode ability' in v_definition) = 0
    or position('v_ability, auth.uid(), v_request' in v_definition) = 0
    or position('set_config(''bf.complex_ability_migration''' in v_definition) = 0 then
    raise exception 'Could not safely update the Fakimal catalog RPC for fixed abilities';
  end if;
  execute v_definition;
end;
$migration$;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  select pg_get_functiondef('public.bf_complex_deck_save(uuid,text,uuid[])'::regprocedure)
    into v_definition;
  v_before := v_definition;
  v_definition := replace(v_definition,
    'c.category not in (''Animal'',''Fusion'')',
    'c.category not in (''Animal'',''Fusion'',''Fakimal'')');
  v_definition := replace(v_definition,
    'c.rarity not in (''common'',''uncommon'',''rare'',''epic'',''legendary'',''mythical'')',
    'c.rarity not in (''common'',''uncommon'',''rare'',''epic'',''legendary'',''mythical'',''one_of_one'')');
  v_definition := replace(v_definition,
    '       or c.complex_ability_id is null
       or c.element is null',
    '       or c.complex_ability_id is null
       or (lower(c.rarity) = ''one_of_one'' and c.category <> ''Fakimal'')
       or not exists (
         select 1 from public.bf_complex_ability_catalog ability
         where ability.id = c.complex_ability_id
           and (not ability.fakimal_only or c.category = ''Fakimal'')
       )
       or c.element is null');
  v_definition := replace(v_definition,
    '    join public.cards c on c.id=selected.card_id and c.owner_id=uid
    group by c.rarity',
    '    join public.cards c on c.id=selected.card_id and c.owner_id=uid
    where lower(c.rarity) <> ''one_of_one''
    group by c.rarity');
  v_definition := replace(v_definition,
    'Every selected card must be an owned Animal or Fusion with a supported rarity and ability',
    'Every selected card must be an owned Animal, Fusion, or Fakimal with a supported rarity and ability');
  if v_definition = v_before
    or position('''Fakimal''' in v_definition) = 0
    or position('lower(c.rarity) <> ''one_of_one''' in v_definition) = 0
    or position('ability.fakimal_only' in v_definition) = 0 then
    raise exception 'Could not safely update the Complex Mode deck-save validation';
  end if;
  execute v_definition;
end;
$migration$;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  select pg_get_functiondef('public.bf_complex_match_bot_cards(uuid,uuid)'::regprocedure)
    into v_definition;
  v_before := v_definition;
  v_definition := replace(v_definition,
    '      and c.complex_ability_id is not null',
    '      and c.complex_ability_id is not null
      and not (c.category = ''Fakimal'' and lower(c.rarity) = ''one_of_one'')
      and not exists (
        select 1 from public.bf_complex_ability_catalog ability
        where ability.id = c.complex_ability_id and ability.fakimal_only
      )');
  if v_definition = v_before or position('lower(c.rarity) = ''one_of_one''' in v_definition) = 0 then
    raise exception 'Could not exclude unique Fakimals from bot deck selection';
  end if;
  execute v_definition;
end;
$migration$;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  select pg_get_functiondef('public.bf_complex_fusion_ability_options(uuid,uuid[])'::regprocedure)
    into v_definition;
  v_before := v_definition;
  v_definition := replace(v_definition,
    'on ability.id=fixed_id',
    'on ability.id=fixed_id and not ability.fakimal_only');
  v_definition := replace(v_definition,
    'where ability.id<>all(used_ids)',
    'where not ability.fakimal_only and ability.id<>all(used_ids)');
  if v_definition = v_before or position('not ability.fakimal_only' in v_definition) = 0 then
    raise exception 'Could not exclude Fakimal-only abilities from Fusion offers';
  end if;
  execute v_definition;
end;
$migration$;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  select pg_get_functiondef(
    'public.bf_fusion_create_once_complex(uuid,text,text,text,integer,uuid[],text,boolean,text,boolean,text)'::regprocedure
  ) into v_definition;
  v_before := v_definition;
  v_definition := replace(v_definition,
    'select 1 from public.bf_complex_ability_catalog where id=p_complex_ability_id',
    'select 1 from public.bf_complex_ability_catalog where id=p_complex_ability_id and not fakimal_only');
  if v_definition = v_before or position('id=p_complex_ability_id and not fakimal_only' in v_definition) = 0 then
    raise exception 'Could not exclude Fakimal-only abilities from Fusion creation';
  end if;
  execute v_definition;
end;
$migration$;

commit;
