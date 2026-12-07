\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end $$;

select set_config('bf.golden_roll_suppressed','on',true);

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_animal record;
  v_regular uuid;
  v_golden uuid;
  v_monochrome uuid;
  v_fusion_identity text;
  v_fusion_regular uuid;
  v_fusion_golden uuid;
  v_fusion_monochrome uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(
    v_user,
    'crate-finish-'||v_user::text||'@game.test',
    jsonb_build_object('username','CrateFinish'||substr(replace(v_user::text,'-',''),1,8))
  );
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  update public.bf_catalog_presentation set art_only=false where singleton;

  select * into v_animal
  from public.bf_random_reward_animal_pool(v_user)
  limit 1;
  if not found then
    raise exception 'No eligible animal is available for the duplicate-pool fixture';
  end if;
  perform set_config('session_replication_role','replica',true);

  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,
    description,copies,is_golden,is_monochrome
  ) values(
    v_user,v_animal.name,v_animal.element,v_animal.power,'Animal',v_animal.rarity,
    v_animal.id,'Crate duplicate finish test.',1,false,false
  ) returning id into v_regular;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,
    description,copies,is_golden,is_monochrome
  ) values(
    v_user,v_animal.name,v_animal.element,v_animal.power,'Animal',v_animal.rarity,
    v_animal.id,'Crate duplicate finish test.',1,true,false
  ) returning id into v_golden;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,
    description,copies,is_golden,is_monochrome
  ) values(
    v_user,v_animal.name,v_animal.element,v_animal.power,'Animal',v_animal.rarity,
    v_animal.id,'Crate duplicate finish test.',1,false,true
  ) returning id into v_monochrome;

  assert exists(
    select 1 from public.bf_crate_candidates(v_user,'wild',true)
    where card_id=v_regular
  ), 'Standard cards must remain eligible for duplicate crate rewards';
  assert not exists(
    select 1 from public.bf_crate_candidates(v_user,'wild',true)
    where card_id in (v_golden,v_monochrome)
  ), 'Golden and Monochrome cards must not enter the duplicate crate pool';

  v_fusion_identity:='fusion:crate-finish-'||replace(v_user::text,'-','');
  update public.bf_crate_types set rarity_weights=null where key='fusion';
  insert into public.bf_discoveries(
    kind,identity,name,element,power,rarity,founder_id,founder_username,discovered_at
  ) values(
    'fusion',v_fusion_identity,'Crate Finish Test Fusion','Air',5,'common',
    v_user,'CrateFinishTest',clock_timestamp()
  );
  insert into public.bf_shared_defaults(identity,image_path,fusion_elements)
  values(
    v_fusion_identity,
    'crate-finish-test/fusion.webp',
    jsonb_build_object('element','Air','secondary_element',null,'tertiary_element',null)
  );
  insert into public.cards(
    owner_id,name,element,power,category,rarity,description,recipe,
    discovery_identity,copies,is_golden,is_monochrome
  ) values(
    v_user,'Crate Finish Test Fusion','Air',5,'Fusion','common',
    'Crate duplicate finish test.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients','[]'::jsonb),
    v_fusion_identity,1,false,false
  ) returning id into v_fusion_regular;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,description,recipe,
    discovery_identity,copies,is_golden,is_monochrome
  ) values(
    v_user,'Crate Finish Test Fusion','Air',5,'Fusion','common',
    'Crate duplicate finish test.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients','[]'::jsonb),
    v_fusion_identity,1,true,false
  ) returning id into v_fusion_golden;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,description,recipe,
    discovery_identity,copies,is_golden,is_monochrome
  ) values(
    v_user,'Crate Finish Test Fusion','Air',5,'Fusion','common',
    'Crate duplicate finish test.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients','[]'::jsonb),
    v_fusion_identity,1,false,true
  ) returning id into v_fusion_monochrome;

  assert exists(
    select 1 from public.bf_crate_fusion_candidates(v_user,'fusion',true)
    where card_id=v_fusion_regular
  ), 'Standard fusion cards must remain eligible for duplicate crate rewards';
  assert not exists(
    select 1 from public.bf_crate_fusion_candidates(v_user,'fusion',true)
    where card_id in (v_fusion_golden,v_fusion_monochrome)
  ), 'Golden and Monochrome fusions must not enter the duplicate crate pool';
  raise notice 'PASS standard animals and fusions remain duplicate-eligible while Golden and Monochrome copies are excluded from both crate pools.';
end
$test$;

rollback;
