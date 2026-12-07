begin;

insert into auth.users(id, email, raw_user_meta_data)
values ('62000000-0000-0000-0000-000000000001', 'fakimal-freeze@game.test', '{"username":"Fakimal Freeze Test"}')
on conflict (id) do nothing;
insert into auth.users(id, email, raw_user_meta_data)
values ('62000000-0000-0000-0000-000000000002', 'fakimal-freeze-copy@game.test', '{"username":"Fakimal Freeze Copy Test"}')
on conflict (id) do nothing;

select set_config('request.jwt.claim.sub', '62000000-0000-0000-0000-000000000001', true);

insert into public.bf_fakimal_catalog(
  name, element, power, rarity, complex_ability_id, created_by, create_request
)
select
  case when i = 1 then 'Isciago' else 'Fakimal Test ' || lpad(i::text, 2, '0') end,
  'Earth',
  4,
  'one_of_one',
  (array[
    'freeze', 'herd', 'pack_leader', 'allogenic', 'hoard', 'nullified', 'sprayer', 'grouper',
    'devour', 'consumer', 'brooder', 'klepto', 'thanatosis', 'autotomy', 'batesian_mimicry', 'decoy'
  ])[i],
  '62000000-0000-0000-0000-000000000001',
  gen_random_uuid()
from generate_series(1, 16) i;

insert into public.cards(
  owner_id, name, element, power, category, rarity, copies, discovery_identity
)
select
  '62000000-0000-0000-0000-000000000001',
  f.name,
  f.element,
  f.power,
  'Fakimal',
  f.rarity,
  1,
  'fakimal-test:' || f.id::text
from public.bf_fakimal_catalog f
where f.created_by = '62000000-0000-0000-0000-000000000001'
order by f.name;

do $test$
declare
  v_card_ids uuid[];
  v_saved jsonb;
  v_isciago public.cards;
begin
  select c.* into v_isciago
  from public.cards c
  where c.owner_id = '62000000-0000-0000-0000-000000000001'
    and c.name = 'Isciago';
  if v_isciago.complex_ability_id <> 'freeze'
    or v_isciago.fakimal_catalog_id is null
    or v_isciago.rarity <> 'one_of_one' then
    raise exception 'Isciago must receive its catalog-bound Freeze ability and 1/1 identity';
  end if;
  if not exists (
    select 1 from public.bf_complex_ability_catalog
    where id = 'freeze' and fakimal_only
  ) then
    raise exception 'Freeze must be reserved for Fakimals';
  end if;

  select array_agg(c.id order by c.name) into v_card_ids
  from public.cards c
  where c.owner_id = '62000000-0000-0000-0000-000000000001'
    and c.fakimal_catalog_id in (
      select f.id from public.bf_fakimal_catalog f
      where f.created_by = '62000000-0000-0000-0000-000000000001'
    );
  v_saved := public.bf_complex_deck_save(null, 'Fakimal test deck', v_card_ids);
  if v_saved->>'owner_id' <> '62000000-0000-0000-0000-000000000001' then
    raise exception 'A full deck of 1/1 Fakimals must save successfully';
  end if;

  begin
    insert into public.bf_fakimal_catalog(
      name, element, power, rarity, complex_ability_id, created_by, create_request
    ) values (
      'Duplicate Ability Fakimal', 'Air', 2, 'common', 'herd',
      '62000000-0000-0000-0000-000000000001', gen_random_uuid()
    );
    raise exception 'Two Fakimals must not share a Complex Mode ability';
  exception when unique_violation then
    null;
  end;

  begin
    update public.cards set complex_ability_id = 'herd' where id = v_isciago.id;
    raise exception 'Fakimal abilities must not be changed on an owned card';
  exception when others then
    if sqlerrm not like '%fixed for each card%' then raise; end if;
  end;

  begin
    insert into public.cards(owner_id, name, element, power, category, rarity, copies, discovery_identity)
    values (
      '62000000-0000-0000-0000-000000000002',
      'Isciago', 'Earth', 4, 'Fakimal', 'one_of_one', 1, 'fakimal-second-owner'
    );
    raise exception 'A Fakimal 1/1 must not be copied to a second owner';
  exception when unique_violation then
    null;
  end;
end;
$test$;

rollback;
