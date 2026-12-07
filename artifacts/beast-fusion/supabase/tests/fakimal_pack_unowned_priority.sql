begin;
set local statement_timeout='90s';

create or replace function public.bf_random_int(p_limit integer)
returns integer
language plpgsql
volatile
set search_path=public,pg_temp
as $$
declare selected_roll text;
begin
  if p_limit=100 then
    selected_roll:=current_setting('test.fakimal_pack_roll',true);
    if selected_roll is not null then return selected_roll::integer; end if;
  end if;
  if p_limit<=1 then return 0; end if;
  if p_limit>1000 then return p_limit-1; end if;
  if p_limit<=0 then raise exception 'Random limit must be positive'; end if;
  return floor(random()*p_limit)::integer;
end
$$;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_exhausted_user uuid:=gen_random_uuid();
  v_rp_user uuid:=gen_random_uuid();
  v_ability text;
  v_catalog_one uuid;
  v_catalog_two uuid;
  v_new_catalog uuid;
  v_unique_catalog uuid;
  v_parent uuid;
  v_request uuid;
  v_result jsonb;
  v_retry jsonb;
  v_before integer;
  v_after integer;
  v_xp_before integer;
  v_coins_before bigint;
  v_inserted integer;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_user,v_user::text||'@fakimal-unowned.test','{"username":"Unowned Pack Test"}'),
    (v_exhausted_user,v_exhausted_user::text||'@fakimal-exhausted.test','{"username":"Exhausted Pack Test"}'),
    (v_rp_user,v_rp_user::text||'@fakimal-rp-unchanged.test','{"username":"RP Pack Test"}');

  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=excluded.balance;

  select ability.id into v_ability
  from public.bf_complex_ability_catalog ability
  where not exists(select 1 from public.bf_fakimal_catalog existing
    where existing.complex_ability_id=ability.id)
  order by ability.id limit 1;
  assert v_ability is not null,'An unused ability is required for a regular Fakimal fixture';
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  ) values(
    'Unowned Pack One '||left(v_user::text,6),'Air',4,'rare',v_ability,
    'test/fakimal-unowned-one.webp',v_user,gen_random_uuid()
  ) returning id into v_catalog_one;

  select ability.id into v_ability
  from public.bf_complex_ability_catalog ability
  where not exists(select 1 from public.bf_fakimal_catalog existing
    where existing.complex_ability_id=ability.id)
  order by ability.id limit 1;
  assert v_ability is not null,'A second unused ability is required for a regular Fakimal fixture';
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  ) values(
    'Unowned Pack Two '||left(v_user::text,6),'Water',5,'epic',v_ability,
    'test/fakimal-unowned-two.webp',v_user,gen_random_uuid()
  ) returning id into v_catalog_two;

  assert (public.bf_fakimal_shop_state()->>'unowned_regular_available')::integer>=2,
    'Main Shop state must report a personalized remaining regular Fakimal count';
  v_before:=(public.bf_fakimal_shop_state()->>'unowned_regular_available')::integer;
  perform set_config('test.fakimal_pack_roll','60',true);
  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'coins',7);
  if v_result#>>'{purchase,reward,kind}'<>'fakimal'
    or v_result#>>'{purchase,card,category}'<>'Fakimal'
    or v_result#>>'{purchase,card,rarity}'='one_of_one'
    or (v_result#>>'{state,unowned_regular_available}')::integer<>v_before-1
    or (v_result#>>'{state,denominator}')::integer<>7727
    or (v_result#>>'{state,balances,coins}')::bigint<>97500 then
    raise exception 'A paid Main Shop pack must guarantee an unowned ordinary Fakimal before the previous XP/cosmetic outcome: %',v_result;
  end if;
  assert not exists(
    select 1 from public.cards owned
    where owned.owner_id=v_user
      and owned.fakimal_catalog_id=(v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid
      and owned.id<>(v_result#>>'{purchase,card,id}')::uuid
  ),'A guaranteed regular Fakimal must not duplicate one the player already owns';
  v_retry:=public.bf_buy_fakimal_pack(v_request,'coins',7);
  assert v_retry->'purchase'=v_result->'purchase'
    and (v_retry#>>'{state,unowned_regular_available}')::integer=v_before-1
    and (v_retry#>>'{state,balances,coins}')::bigint=97500,
    'A replay must keep the same card, balance, and remaining count';

  v_coins_before:=(public.bf_fakimal_shop_state()#>>'{balances,coins}')::bigint;
  v_before:=(public.bf_fakimal_shop_state()->>'unowned_regular_available')::integer;
  perform set_config('test.fakimal_pack_roll','99',true);
  v_request:=gen_random_uuid();
  v_result:=public.bf_buy_fakimal_pack(v_request,'free',7);
  if v_result#>>'{purchase,currency}'<>'free'
    or (v_result#>>'{purchase,cost}')::integer<>0
    or v_result#>>'{purchase,reward,kind}'<>'fakimal'
    or (v_result#>>'{state,unowned_regular_available}')::integer<>v_before-1
    or (v_result#>>'{state,balances,coins}')::bigint<>v_coins_before
    or exists(select 1 from public.bf_coin_events event
      where event.user_id=v_user and event.event_key='fakimal-pack:'||v_request::text) then
    raise exception 'The free daily Main Shop pack must share the unowned Fakimal guarantee without spending coins: %',v_result;
  end if;
  v_retry:=public.bf_buy_fakimal_pack(v_request,'free',7);
  assert v_retry->'purchase'=v_result->'purchase'
    and (v_retry#>>'{state,unowned_regular_available}')::integer=v_before-1,
    'Retrying the free pack must not grant another Fakimal';

  perform set_config('request.jwt.claim.sub',v_exhausted_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_exhausted_user,100000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_decathlon_medals(user_id,balance) values(v_exhausted_user,10000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_trophy_wars_gems(user_id,balance) values(v_exhausted_user,2000)
    on conflict(user_id) do update set balance=excluded.balance;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,discovery_identity
  )
  select v_exhausted_user,left(animal.name,40),animal.element,animal.power,'Animal',
    animal.rarity,animal.id,animal.species,animal.art_seed,'test-owned-long-animal:'||animal.id::text
  from public.bf_crate_animal_pool animal
  where length(animal.name)>40
  on conflict(owner_id,source_catalog_id,is_golden,is_monochrome)
    where source_catalog_id is not null do nothing;
  assert exists(
    select 1 from public.bf_crate_animal_pool animal
    where length(animal.name)<=40
      and not exists(select 1 from public.cards owned
        where owned.owner_id=v_exhausted_user and owned.source_catalog_id=animal.id and owned.copies>0)
  ),'The animal fallback fixture needs one eligible unowned short catalog name';
  insert into public.cards(owner_id,name,element,power,category,rarity,fakimal_catalog_id,image_path)
  select v_exhausted_user,f.name,f.element,f.power,'Fakimal',f.rarity,f.id,
    'shared:'||coalesce(f.animated_image_path,f.still_image_path,f.image_path)
  from public.bf_fakimal_catalog f
  where f.rarity<>'one_of_one' and f.complex_ability_id is not null
    and coalesce(f.animated_image_path,f.still_image_path,f.image_path) is not null
    and not exists(select 1 from public.bf_fakimal_unique_claims claimed where claimed.catalog_id=f.id);
  get diagnostics v_inserted=row_count;
  assert v_inserted>=2,'The exhausted-player fixture must own all eligible regular Fakimals';
  assert (public.bf_fakimal_shop_state()->>'unowned_regular_available')::integer=0,
    'The Main Shop must report when a player has collected all eligible regular Fakimals';

  select total_xp into v_xp_before from public.profiles where id=v_exhausted_user;
  perform set_config('test.fakimal_pack_roll','0',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  if v_result#>>'{purchase,reward,kind}'<>'xp_cosmetic'
    or (v_result#>>'{purchase,reward,account_xp}')::integer<>500
    or (v_result#>>'{state,denominator}')::integer<>7777
    or (select total_xp from public.profiles where id=v_exhausted_user)<>v_xp_before+500 then
    raise exception 'An exhausted Main Shop pack must replace a duplicate Fakimal with XP and a cosmetic: %',v_result;
  end if;

  select id into v_parent from public.bf_animal_catalog order by id limit 1;
  assert v_parent is not null,'An animal parent is required for an alternative Variant fixture';
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request)
  values('animal:'||v_parent::text,'Unowned Fakimal Pack Variant '||left(v_user::text,6),
    'test/fakimal-pack-variant.webp',v_user,gen_random_uuid());

  perform set_config('test.fakimal_pack_roll','10',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'medals',7);
  assert v_result#>>'{purchase,reward,kind}'='variant',
    'An exhausted pack must still grant an unowned Variant from its existing fallback pool';
  perform set_config('test.fakimal_pack_roll','35',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'gems',7);
  assert v_result#>>'{purchase,reward,kind}'='animal'
    and v_result#>>'{purchase,card,rarity}' in ('rare','epic','legendary','mythical'),
    'An exhausted pack must still grant an unowned Rare-or-better animal';

  select ability.id into v_ability
  from public.bf_complex_ability_catalog ability
  where not exists(select 1 from public.bf_fakimal_catalog existing
    where existing.complex_ability_id=ability.id)
  order by ability.id limit 1;
  assert v_ability is not null,'An unused ability is required for a 1/1 fixture';
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  ) values(
    'Exhausted Pack Unique '||left(v_exhausted_user::text,6),'Earth',6,'one_of_one',v_ability,
    'test/fakimal-exhausted-unique.webp',v_user,gen_random_uuid()
  ) returning id into v_unique_catalog;

  insert into public.bf_fakimal_pack_odds(user_id,denominator) values(v_exhausted_user,7)
  on conflict(user_id) do update set denominator=7;
  perform set_config('test.fakimal_pack_roll','0',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  if not (v_result#>>'{purchase,jackpot}')::boolean
    or v_result#>>'{purchase,card,rarity}'<>'one_of_one'
    or (v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid is distinct from v_unique_catalog
    or (v_result#>>'{state,denominator}')::integer<>7777 then
    raise exception 'Eligible 1/1 rewards must remain possible after regular Fakimals are exhausted: %',v_result;
  end if;

  select ability.id into v_ability
  from public.bf_complex_ability_catalog ability
  where not exists(select 1 from public.bf_fakimal_catalog existing
    where existing.complex_ability_id=ability.id)
  order by ability.id limit 1;
  assert v_ability is not null,'An unused ability is required for a later ordinary Fakimal fixture';
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  ) values(
    'Later Eligible Fakimal '||left(v_exhausted_user::text,6),'Water',4,'rare',v_ability,
    'test/fakimal-later-eligible.webp',v_user,gen_random_uuid()
  ) returning id into v_new_catalog;
  assert (public.bf_fakimal_shop_state()->>'unowned_regular_available')::integer=1,
    'Newly eligible Fakimals must reopen the player-specific guarantee';
  perform set_config('test.fakimal_pack_roll','99',true);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  if v_result#>>'{purchase,reward,kind}'<>'fakimal'
    or (v_result#>>'{purchase,card,fakimal_catalog_id}')::uuid is distinct from v_new_catalog
    or (v_result#>>'{state,unowned_regular_available}')::integer<>0 then
    raise exception 'A newly eligible Fakimal must be guaranteed even when the old roll selected XP/cosmetic: %',v_result;
  end if;

  perform set_config('request.jwt.claim.sub',v_rp_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_fakimal_rogue_progress(user_id,total_rp_earned,rp_toward_pack,packs_ready)
  values(v_rp_user,500,0,1);
  v_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'rp',7);
  assert v_result#>>'{purchase,reward,kind}'='fakimal'
    and v_result#>>'{purchase,card,category}'='Fakimal'
    and (v_result#>>'{purchase,cost}')::integer=0
    and (v_result#>>'{state,roguelite_progress,packs_ready}')::integer=0,
    'The earned 500-RP Fakimal progress claim must retain its existing behavior';

  raise notice 'PASS: paid and free Main Shop packs award unowned regular Fakimals first, fall back after exhaustion, keep 1/1s available, and leave RP claims unchanged.';
end
$test$;

rollback;
