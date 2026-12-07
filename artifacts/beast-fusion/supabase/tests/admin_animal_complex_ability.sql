begin;

insert into auth.users(id,email,raw_user_meta_data)
values
 ('56700000-0000-0000-0000-000000000001','ability-admin@game.test','{"username":"AbilityAdmin"}'),
 ('56700000-0000-0000-0000-000000000002','ability-player@game.test','{"username":"AbilityPlayer"}')
on conflict(id) do nothing;
insert into public.bf_admin_users(user_id)
values('56700000-0000-0000-0000-000000000001')
on conflict(user_id) do nothing;

do $$
declare
  first_ability text;
  second_ability text;
  created jsonb;
  catalog_entry jsonb;
  art_entry jsonb;
  animal_id uuid;
  card_id uuid;
  identity text;
  current_user_id uuid:='56700000-0000-0000-0000-000000000001';
begin
  select id into first_ability from public.bf_complex_ability_catalog order by id limit 1;
  select id into second_ability from public.bf_complex_ability_catalog where id<>first_ability order by id limit 1;
  if first_ability is null or second_ability is null then
    raise exception 'Complex Mode ability fixture catalog is incomplete';
  end if;

  perform set_config('request.jwt.claim.sub','56700000-0000-0000-0000-000000000002',true);
  begin
    perform public.bf_admin_create_animal(jsonb_build_object(
      'name','Unauthorized Ability Fixture','species','Test','element','Air','power',3,
      'rarity','common','complex_ability_id',first_ability
    ));
    raise exception 'A non-admin changed the animal catalog';
  exception when others then
    if sqlerrm='A non-admin changed the animal catalog' then raise; end if;
    if sqlerrm not ilike '%administrator%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub',current_user_id::text,true);
  created:=public.bf_admin_create_animal(jsonb_build_object(
    'name','Ability Fixture '||substring(gen_random_uuid()::text,1,8),
    'species','Ability Fixture','element','Air','power',3,'rarity','common',
    'complex_ability_id',first_ability
  ));
  animal_id:=(created->>'id')::uuid;
  identity:=created->>'identity';
  if animal_id is null or identity is null then
    raise exception 'Admin animal creation did not return the new catalog identity';
  end if;
  if (created->>'complex_ability_id') is distinct from first_ability
    or (select complex_ability_id from public.bf_animal_catalog where id=animal_id) is distinct from first_ability then
    raise exception 'New animal did not save the explicitly chosen Complex Mode ability';
  end if;

  insert into public.cards(
    owner_id,name,element,power,category,rarity,copies,complex_ability_id,
    source_catalog_id,discovery_identity,image_path
  ) values(
    '56700000-0000-0000-0000-000000000002','Ability Fixture Copy','Air',3,'Animal',
    'common',1,first_ability,animal_id,identity,''
  ) returning id into card_id;

  perform public.bf_admin_update_animal(identity,null,null,null,false,false,second_ability);
  if (select complex_ability_id from public.bf_animal_catalog where id=animal_id) is distinct from second_ability then
    raise exception 'Admin ability edit did not update the shared animal catalog';
  end if;
  if (select complex_ability_id from public.cards where id=card_id) is distinct from second_ability then
    raise exception 'Admin ability edit did not update an owned copy';
  end if;

  begin
    perform public.bf_admin_update_animal(identity,null,null,null,false,false,'not-a-real-ability');
    raise exception 'An invalid ability was accepted';
  exception when others then
    if sqlerrm='An invalid ability was accepted' then raise; end if;
    if sqlerrm not ilike '%valid Complex Mode ability%' then raise; end if;
  end;

  select item into catalog_entry
    from jsonb_array_elements(public.bf_admin_catalog_filtered_sorted(
      'animal','Ability Fixture',0,false,null,null,'name'
    )->'entries') item
    where item->>'identity'=identity;
  if catalog_entry->>'complex_ability_id' is distinct from second_ability then
    raise exception 'Admin catalog response omitted the current Complex Mode ability';
  end if;

  select item into art_entry
    from jsonb_array_elements(public.bf_admin_commons_art_catalog(identity,0,true)->'entries') item
    where item->>'identity'=identity;
  if art_entry->>'complex_ability_id' is distinct from second_ability
    or not (art_entry ? 'exclusive') then
    raise exception 'Art importer response omitted the animal ability or exclusivity setting';
  end if;

  raise notice 'PASS: animal abilities can be selected at creation, changed by admins, and synchronized to owned copies and both catalog views.';
end
$$;

rollback;
