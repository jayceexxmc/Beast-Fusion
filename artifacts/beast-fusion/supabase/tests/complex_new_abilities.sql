\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_ability text;
  v_count integer;
  v_mythical_count integer;
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'consumer' and deck_limit = 1
  ) then
    raise exception 'Consumer must be limited to one card per deck.';
  end if;
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'shell' and description like '%gain 1–4 Power.'
  ) then
    raise exception 'Shell must grant between 1 and 4 Power.';
  end if;

  foreach v_ability in array array['vore', 'resurrect', 'execution', 'shove']
  loop
    select count(*), count(*) filter (where rarity = 'mythical')
      into v_count, v_mythical_count
    from public.bf_animal_catalog
    where complex_ability_id = v_ability;

    if v_count < 1 or v_mythical_count < 1 then
      raise exception 'Ability % needs an animal and at least one Mythical animal.', v_ability;
    end if;
  end loop;

  if exists (
    select 1
    from public.cards card
    join public.bf_animal_catalog animal on animal.id = card.source_catalog_id
    where card.category = 'Animal'
      and animal.complex_ability_id in ('vore', 'resurrect', 'execution', 'shove')
      and card.complex_ability_id is distinct from animal.complex_ability_id
  ) then
    raise exception 'Owned Animal cards must match their updated catalog ability.';
  end if;
end
$test$;

rollback;
