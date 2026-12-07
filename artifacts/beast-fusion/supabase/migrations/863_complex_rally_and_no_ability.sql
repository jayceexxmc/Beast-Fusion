begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Store the no-ability state as a catalog value so existing card, fusion, and
-- variant constraints continue to work without treating it as an ability.
insert into public.bf_complex_ability_catalog(
  id, name, description, deck_limit, lane_limit, sort_order, fakimal_only
)
select
  'none',
  'No ability',
  'This card has no Complex Mode ability.',
  null,
  null,
  coalesce(max(sort_order), 0) + 1,
  false
from public.bf_complex_ability_catalog
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  deck_limit = null,
  lane_limit = null,
  fakimal_only = false;

insert into public.bf_complex_ability_catalog(
  id, name, description, deck_limit, lane_limit, sort_order, fakimal_only
)
select
  'rally',
  'Rally',
  'While this card is active on the field, all allied cards with no ability gain +3 Power. Multiple active Rally cards stack.',
  2,
  null,
  coalesce(max(sort_order), 0) + 1,
  false
from public.bf_complex_ability_catalog
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  deck_limit = excluded.deck_limit,
  lane_limit = excluded.lane_limit,
  fakimal_only = false;

-- No-ability is a selectable state, not an automatic default for new animals.
do $migration$
declare
  v_definition text := pg_get_functiondef('public.bf_complex_animal_ability(text,text,text)'::regprocedure);
  v_before text;
begin
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    $old$  where not fakimal_only
    and id not in ($old$,
    $new$  where not fakimal_only
    and id <> 'none'
    and id not in ($new$
  );
  if v_definition = v_before
    or position($needle$and id <> 'none'$needle$ in v_definition) = 0 then
    raise exception 'Could not safely exclude the no-ability sentinel from automatic animal assignment';
  end if;
  execute v_definition;
end
$migration$;

-- Several distinct 1/1 Fakimals may have no ability; preserve uniqueness for
-- every actual ability.
drop index if exists public.bf_fakimal_catalog_unique_complex_ability;
create unique index bf_fakimal_catalog_unique_complex_ability
  on public.bf_fakimal_catalog(complex_ability_id)
  where rarity = 'one_of_one' and complex_ability_id <> 'none';

-- The admin RPC enforces the same 1/1 uniqueness rule before the index does.
do $migration$
declare
  v_definition text := pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_before text;
begin
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    $old$if v_rarity = 'one_of_one' and exists (
      select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and rarity = 'one_of_one'
    ) then$old$,
    $new$if v_rarity = 'one_of_one' and v_ability <> 'none' and exists (
      select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and rarity = 'one_of_one'
    ) then$new$
  );
  v_definition := replace(
    v_definition,
    $old$if v_rarity = 'one_of_one' and exists (
      select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and rarity = 'one_of_one' and id <> v_id
    ) then$old$,
    $new$if v_rarity = 'one_of_one' and v_ability <> 'none' and exists (
      select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and rarity = 'one_of_one' and id <> v_id
    ) then$new$
  );
  if v_definition = v_before
    or position($needle$v_ability <> 'none' and exists$needle$ in v_definition) = 0
    or position($needle$Each 1/1 Fakimal must have its own unique Complex Mode ability$needle$ in v_definition) = 0 then
    raise exception 'Could not safely allow multiple no-ability 1/1 Fakimals';
  end if;
  execute v_definition;
end
$migration$;

-- Make the no-ability choice an explicit, dependable option when players
-- choose a permanent Fusion ability. Do not rely on a random offer.
do $migration$
declare
  v_definition text := pg_get_functiondef('public.bf_complex_fusion_ability_options(uuid,uuid[])'::regprocedure);
  v_before text;
begin
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    $old$where not ability.fakimal_only and ability.id<>all(used_ids)$old$,
    $new$where not ability.fakimal_only and ability.id <> 'none' and ability.id<>all(used_ids)$new$
  );
  v_definition := replace(
    v_definition,
    $old$  end if;
  insert into public.bf_complex_fusion_ability_options(user_id,request_id,parent_card_ids,fusion_identity,options)$old$,
    $new$  end if;
  if fixed_id is null then
    result := result || jsonb_build_array(jsonb_build_object(
      'parent_card_id', p_parent_cards[1],
      'parent_name', 'Any ingredient',
      'ability_id', 'none',
      'ability_name', 'No ability',
      'description', 'This Fusion will have no Complex Mode ability.',
      'fixed', false,
      'no_ability_choice', true
    ));
  end if;
  insert into public.bf_complex_fusion_ability_options(user_id,request_id,parent_card_ids,fusion_identity,options)$new$
  );
  if v_definition = v_before
    or position($needle$ability.id <> 'none' and ability.id<>all(used_ids)$needle$ in v_definition) = 0
    or position($needle$'no_ability_choice', true$needle$ in v_definition) = 0 then
    raise exception 'Could not safely add the explicit no-ability Fusion choice';
  end if;
  execute v_definition;
end
$migration$;

commit;
