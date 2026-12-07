\set ON_ERROR_STOP on
begin;

do $guard$
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$guard$;

update public.bf_catalog_presentation set art_only=false where singleton;
update public.bf_crate_types set rarity_weights=null where key in ('wild','fusion');

do $test$
declare
  graded_owner uuid:=gen_random_uuid();
  other_owner uuid:=gen_random_uuid();
  animal record;
  animal_card uuid;
  other_animal_card uuid;
  fusion_identity text;
  graded_fusion_card uuid;
  other_fusion_card uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (graded_owner,'graded-owner-'||graded_owner::text||'@game.test',
      jsonb_build_object('username','GradedOwner'||substr(replace(graded_owner::text,'-',''),1,8))),
    (other_owner,'graded-other-'||other_owner::text||'@game.test',
      jsonb_build_object('username','GradedOther'||substr(replace(other_owner::text,'-',''),1,8)));

  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('bf.reward_user_id','',true);
  perform set_config('session_replication_role','replica',true);

  select pool.* into animal
  from public.bf_random_reward_animal_pool(null) pool
  join public.bf_shared_defaults art
    on art.identity='animal:'||pool.id::text
   and nullif(trim(art.image_path),'') is not null
  order by pool.id
  limit 1;
  if not found then
    raise exception 'No eligible animal available for graded-reward fixture';
  end if;

  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,
    description,copies,is_golden,is_monochrome
  ) values
    (graded_owner,animal.name,animal.element,animal.power,'Animal',animal.rarity,
      animal.id,'Graded reward exclusion test.',1,false,false),
    (other_owner,animal.name,animal.element,animal.power,'Animal',animal.rarity,
      animal.id,'Graded reward exclusion test.',1,false,false);

  select id into animal_card
  from public.cards
  where owner_id=graded_owner and source_catalog_id=animal.id;
  select id into other_animal_card
  from public.cards
  where owner_id=other_owner and source_catalog_id=animal.id;

  insert into public.bf_card_grades(
    card_id,owner_id,grade,grade_status,result_due_at
  ) values (
    animal_card,graded_owner,null,'pending',clock_timestamp()+interval '1 hour'
  );

  if exists(
    select 1 from public.bf_random_reward_animal_pool(graded_owner)
    where id=animal.id
  ) then
    raise exception 'A graded animal remained in its owner’s public reward pool';
  end if;
  if exists(
    select 1 from public.bf_illustrated_reward_pool(graded_owner)
    where id=animal.id
  ) then
    raise exception 'A graded animal remained in the illustrated reward pool';
  end if;
  if not exists(
    select 1 from public.bf_random_reward_animal_pool(other_owner)
    where id=animal.id
  ) then
    raise exception 'A graded copy incorrectly removed its animal from other players’ rewards';
  end if;

  perform set_config('bf.reward_user_id',graded_owner::text,true);
  if exists(select 1 from public.bf_crate_animal_pool where id=animal.id) then
    raise exception 'A direct public reward-pool query exposed the graded animal';
  end if;
  perform set_config('bf.reward_user_id',other_owner::text,true);
  if not exists(select 1 from public.bf_crate_animal_pool where id=animal.id) then
    raise exception 'An ungraded animal was incorrectly removed from another player’s public reward pool';
  end if;
  perform set_config('bf.reward_user_id','',true);
  if exists(
    select 1 from public.bf_crate_candidates(graded_owner,'wild',true)
    where card_id=animal_card
  ) then
    raise exception 'A graded animal appeared in the duplicate crate';
  end if;
  if not exists(
    select 1 from public.bf_crate_candidates(other_owner,'wild',true)
    where card_id=other_animal_card
  ) then
    raise exception 'An ungraded animal was incorrectly removed from another player’s duplicate crate';
  end if;

  fusion_identity:='fusion:graded-reward-'||replace(graded_owner::text,'-','');
  insert into public.bf_discoveries(
    kind,identity,name,element,power,rarity,founder_id,founder_username,discovered_at
  ) values (
    'fusion',fusion_identity,'Graded Reward Test Fusion','Air',5,'common',
    graded_owner,'GradedRewardTest',clock_timestamp()
  );
  insert into public.bf_shared_defaults(identity,image_path,fusion_elements)
  values(
    fusion_identity,'graded-reward-test/fusion.webp',
    jsonb_build_object('element','Air','secondary_element',null,'tertiary_element',null)
  );
  insert into public.cards(
    owner_id,name,element,power,category,rarity,description,recipe,
    discovery_identity,copies,is_golden,is_monochrome
  ) values
    (graded_owner,'Graded Reward Test Fusion','Air',5,'Fusion','common',
      'Graded reward exclusion test.',jsonb_build_object('parents','[]'::jsonb,'ingredients','[]'::jsonb),
      fusion_identity,1,false,false),
    (other_owner,'Graded Reward Test Fusion','Air',5,'Fusion','common',
      'Graded reward exclusion test.',jsonb_build_object('parents','[]'::jsonb,'ingredients','[]'::jsonb),
      fusion_identity,1,false,false);

  select id into graded_fusion_card
  from public.cards where owner_id=graded_owner and discovery_identity=fusion_identity;
  select id into other_fusion_card
  from public.cards where owner_id=other_owner and discovery_identity=fusion_identity;

  insert into public.bf_card_grades(card_id,owner_id,grade)
  values(graded_fusion_card,graded_owner,10);

  if exists(
    select 1 from public.bf_crate_fusion_candidates(graded_owner,'fusion',true)
    where card_id=graded_fusion_card
  ) then
    raise exception 'A graded fusion appeared in the duplicate crate';
  end if;
  if not exists(
    select 1 from public.bf_crate_fusion_candidates(other_owner,'fusion',true)
    where card_id=other_fusion_card
  ) then
    raise exception 'An ungraded fusion was incorrectly removed from another player’s duplicate crate';
  end if;

  raise notice 'PASS: graded animal and fusion copies are excluded from their owner’s public rewards and duplicate crates, while other players remain eligible.';
end
$test$;

rollback;
