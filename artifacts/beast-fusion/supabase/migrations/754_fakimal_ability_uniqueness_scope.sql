begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $migration$
begin
  if exists (
    select 1
    from public.bf_fakimal_catalog
    where rarity = 'one_of_one'
    group by complex_ability_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate abilities already exist among 1/1 Fakimals';
  end if;
end
$migration$;

drop index if exists public.bf_fakimal_catalog_unique_complex_ability;
create unique index bf_fakimal_catalog_unique_complex_ability
  on public.bf_fakimal_catalog (complex_ability_id)
  where rarity = 'one_of_one';

do $migration$
declare
  v_definition text := pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_before text := v_definition;
begin
  v_definition := replace(
    v_definition,
    $old$      'used_ability_ids', (select coalesce(jsonb_agg(f.complex_ability_id), '[]'::jsonb) from public.bf_fakimal_catalog f),$old$,
    $new$      'used_ability_ids', (select coalesce(jsonb_agg(f.complex_ability_id), '[]'::jsonb) from public.bf_fakimal_catalog f where f.rarity = 'one_of_one'),$new$
  );
  v_definition := replace(
    v_definition,
    $old$if exists (select 1 from public.bf_fakimal_catalog where complex_ability_id = v_ability) then$old$,
    $new$if v_rarity = 'one_of_one' and exists (
      select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and rarity = 'one_of_one'
    ) then$new$
  );
  v_definition := replace(
    v_definition,
    $old$if exists (select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and id <> v_id) then$old$,
    $new$if v_rarity = 'one_of_one' and exists (
      select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and rarity = 'one_of_one' and id <> v_id
    ) then$new$
  );
  v_definition := replace(
    v_definition,
    $old$Each Fakimal must have its own unique Complex Mode ability$old$,
    $new$Each 1/1 Fakimal must have its own unique Complex Mode ability$new$
  );

  if v_definition = v_before
    or position('f.rarity = ''one_of_one''' in v_definition) = 0
    or position('v_rarity = ''one_of_one'' and exists' in v_definition) = 0
    or position('Each 1/1 Fakimal must have its own unique Complex Mode ability' in v_definition) = 0 then
    raise exception 'Could not safely update the Fakimal ability uniqueness rules';
  end if;

  execute v_definition;
end
$migration$;

commit;
