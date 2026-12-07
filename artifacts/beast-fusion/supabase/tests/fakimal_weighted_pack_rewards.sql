begin;
set local statement_timeout='60s';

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
  if p_limit=7777 then return 7776; end if;
  if p_limit=10000 then return 200; end if;
  if p_limit<=0 then raise exception 'Random limit must be positive'; end if;
  return floor(random()*p_limit)::integer;
end
$$;

do $test$
declare
  uid uuid:=gen_random_uuid();
  rp_uid uuid:=gen_random_uuid();
  parent_id uuid;
  fakimal_catalog uuid;
  fakimal_ability text;
  request_variant uuid:=gen_random_uuid();
  request_animal uuid:=gen_random_uuid();
  request_xp uuid:=gen_random_uuid();
  request_rp uuid:=gen_random_uuid();
  request_free uuid:=gen_random_uuid();
  result_value jsonb;
  retry_value jsonb;
  reward_variant uuid;
  reward_animal uuid;
  reward_cosmetic uuid;
  xp_before integer;
  coins_before bigint;
begin
  assert not has_function_privilege('authenticated',
    'public.bf_fakimal_pack_award_alternative(uuid,uuid,text)','execute');
  assert not has_function_privilege('authenticated',
    'public.bf_fakimal_pack_reward_kind(text,integer)','execute');
  assert public.bf_fakimal_pack_reward_kind('coins',0)='fakimal';
  assert public.bf_fakimal_pack_reward_kind('coins',9)='fakimal';
  assert public.bf_fakimal_pack_reward_kind('coins',10)='variant';
  assert public.bf_fakimal_pack_reward_kind('coins',34)='variant';
  assert public.bf_fakimal_pack_reward_kind('coins',35)='animal';
  assert public.bf_fakimal_pack_reward_kind('coins',59)='animal';
  assert public.bf_fakimal_pack_reward_kind('coins',60)='xp_cosmetic';
  assert public.bf_fakimal_pack_reward_kind('coins',99)='xp_cosmetic';
  assert public.bf_fakimal_pack_reward_kind('rp',99)='fakimal';

  insert into auth.users(id,email,raw_user_meta_data)
  values(uid,uid::text||'@fakimal-weighted.test','{"username":"Weighted Pack Test"}');
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(uid,10000)
  on conflict(user_id) do update set balance=excluded.balance;
  insert into public.bf_care_decathlon_medals(user_id,balance) values(uid,1000);
  insert into public.bf_trophy_wars_gems(user_id,balance) values(uid,200);
  select id into parent_id from public.bf_animal_catalog limit 1;
  assert parent_id is not null, 'A catalog animal is required for the variant fixture';
  select ability.id into fakimal_ability
  from public.bf_complex_ability_catalog ability
  where not exists(
    select 1 from public.bf_fakimal_catalog existing
    where existing.complex_ability_id=ability.id
  )
  order by ability.id limit 1;
  assert fakimal_ability is not null, 'An unused Complex ability is required for the Fakimal fixture';
  insert into public.bf_fakimal_catalog(
    name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
  ) values (
    'Weighted Pack Fixture Fakimal','Air',4,'rare',fakimal_ability,
    'test/weighted-pack-fakimal.webp',uid,gen_random_uuid()
  ) returning id into fakimal_catalog;
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request)
  values('animal:'||parent_id::text,'Weighted Pack Fixture','test/weighted-pack-variant.webp',uid,gen_random_uuid());

  perform set_config('test.fakimal_pack_roll','10',true);
  result_value:=public.bf_buy_fakimal_pack(request_variant,'coins',7);
  assert result_value#>>'{purchase,reward,kind}'='variant',
    'A 25% roll must award an unowned variant';
  assert (result_value#>>'{state,denominator}')::integer=7777,
    'A variant reward must not change saved Fakimal odds';
  reward_variant:=(result_value#>>'{purchase,reward,variant,id}')::uuid;
  assert exists(select 1 from public.bf_variant_ownership ownership
    where ownership.user_id=uid and ownership.variant_id=reward_variant);
  retry_value:=public.bf_buy_fakimal_pack(request_variant,'coins',7);
  assert retry_value->'purchase'=result_value->'purchase',
    'A retried variant reward must return its saved receipt';
  assert (select count(*)=1 from public.bf_variant_ownership ownership
    where ownership.user_id=uid and ownership.variant_id=reward_variant);

  perform set_config('test.fakimal_pack_roll','35',true);
  result_value:=public.bf_buy_fakimal_pack(request_animal,'medals',7);
  assert result_value#>>'{purchase,reward,kind}'='animal',
    'A 25% roll must award an unowned Rare-or-better animal';
  reward_animal:=(result_value#>>'{purchase,card,source_catalog_id}')::uuid;
  assert result_value#>>'{purchase,card,category}'='Animal'
    and result_value#>>'{purchase,card,rarity}' in ('rare','epic','legendary','mythical')
    and exists(select 1 from public.cards c where c.id=(result_value#>>'{purchase,card,id}')::uuid
      and c.owner_id=uid and c.source_catalog_id=reward_animal and c.copies>0);
  assert (result_value#>>'{state,denominator}')::integer=7777,
    'An animal reward must not change saved Fakimal odds';

  select total_xp into xp_before from public.profiles where id=uid;
  perform set_config('test.fakimal_pack_roll','60',true);
  result_value:=public.bf_buy_fakimal_pack(request_xp,'gems',7);
  assert result_value#>>'{purchase,reward,kind}'='xp_cosmetic'
    and (result_value#>>'{purchase,reward,account_xp}')::integer=500,
    'A 40% roll must grant 500 account XP and a random cosmetic';
  reward_cosmetic:=(result_value#>>'{purchase,reward,cosmetic,id}')::uuid;
  assert (select total_xp=xp_before+500 from public.profiles where id=uid);
  assert exists(select 1 from public.bf_cosmetic_items item
    where item.id=reward_cosmetic and item.user_id=uid
      and item.source_exploration=request_xp
      and item.key not in ('outline-black','outline-white'));
  assert (result_value#>>'{state,denominator}')::integer=7777,
    'An XP-and-cosmetic reward must not change saved Fakimal odds';
  retry_value:=public.bf_buy_fakimal_pack(request_xp,'gems',7);
  assert retry_value->'purchase'=result_value->'purchase'
    and (select total_xp=xp_before+500 from public.profiles where id=uid)
    and (select count(*)=1 from public.bf_cosmetic_items item
      where item.user_id=uid and item.source_exploration=request_xp),
    'A retried XP-and-cosmetic reward must not grant twice';

  insert into public.bf_variant_ownership(user_id,variant_id)
  select uid,variant.id
  from public.bf_crate_variant_pool pool
  join public.bf_card_variants variant on variant.id=pool.id
  where not variant.exclusive
    and variant.raid_event_id is null
    and variant.room_raid_template_id is null
    and not variant.ranked_prize
  on conflict do nothing;
  perform set_config('test.fakimal_pack_roll','10',true);
  result_value:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  assert result_value#>>'{purchase,reward,kind}'='xp_cosmetic'
    and (result_value#>>'{purchase,reward,account_xp}')::integer=500
    and (select total_xp=xp_before+1000 from public.profiles where id=uid)
    and (result_value#>>'{state,denominator}')::integer=7777,
    'An exhausted unowned Variant pool must fall back to XP and a cosmetic without changing Fakimal odds';

  select balance into coins_before from public.bf_wallets where user_id=uid;
  perform set_config('test.fakimal_pack_roll','60',true);
  result_value:=public.bf_buy_fakimal_pack(request_free,'free',7);
  assert result_value#>>'{purchase,currency}'='free'
    and (result_value#>>'{purchase,cost}')::integer=0,
    'A free daily pack must be recorded with zero cost';
  assert (select balance>=coins_before from public.bf_wallets where user_id=uid)
    and not exists(select 1 from public.bf_coin_events event
      where event.user_id=uid and event.event_key='fakimal-pack:'||request_free::text),
    'A free daily pack must not debit coins';
  assert result_value#>>'{purchase,reward,kind}'='xp_cosmetic',
    'A free daily pack must use the weighted table without spending currency';

  perform set_config('test.fakimal_pack_roll','0',true);
  result_value:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins',7);
  assert result_value#>>'{purchase,reward,kind}'='fakimal'
    and result_value#>>'{purchase,card,category}'='Fakimal'
    and (result_value#>>'{purchase,card,fakimal_catalog_id}')::uuid=fakimal_catalog
    and (result_value#>>'{state,denominator}')::integer=7727,
    'The 10% standard-pack outcome must award a Fakimal';

  insert into auth.users(id,email,raw_user_meta_data)
  values(rp_uid,rp_uid::text||'@fakimal-rp.test','{"username":"RP Reward Test"}');
  perform set_config('request.jwt.claim.sub',rp_uid::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(rp_uid,0)
  on conflict(user_id) do nothing;
  insert into public.bf_fakimal_rogue_progress(user_id,total_rp_earned,rp_toward_pack,packs_ready)
  values(rp_uid,500,0,1);
  insert into public.bf_fakimal_unique_claims(catalog_id)
  select fakimal.id from public.bf_fakimal_catalog fakimal
  where fakimal.rarity='one_of_one'
  on conflict(catalog_id) do nothing;
  result_value:=public.bf_buy_fakimal_pack(request_rp,'rp',7);
  assert result_value#>>'{purchase,reward,kind}'='fakimal'
    and result_value#>>'{purchase,card,category}'='Fakimal'
    and (result_value#>>'{state,roguelite_progress,packs_ready}')::integer=0
    and (result_value#>>'{state,denominator}')::integer=7677
    and (result_value#>>'{purchase,cost}')::integer=0,
    'A 500 RP progress redemption always grants a Fakimal without spending run RP';
  retry_value:=public.bf_buy_fakimal_pack(request_rp,'rp',7);
  assert retry_value->'purchase'=result_value->'purchase'
    and (retry_value#>>'{state,roguelite_progress,packs_ready}')::integer=0,
    'A retried Rogue Run Fakimal claim must return the same guaranteed reward';

  raise notice 'PASS: standard Fakimal packs use 10/25/25/40 weighted outcomes, retries save each reward once, and 500 RP claims guarantee a Fakimal.';
end
$test$;

rollback;
