\set ON_ERROR_STOP on
begin;

create or replace function public.bf_completion_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql stable security definer set search_path=public,pg_temp as $test_pool$
 select a.* from public.bf_crate_animal_pool a
 where a.rarity in ('common','uncommon','rare','epic')
 union all
 select a.id,a.name,a.element,a.power,'legendary'::text,a.species,a.art_seed,a.scientific_name,a.source_url
 from (select * from public.bf_crate_animal_pool where rarity='epic' limit 1) a
 union all
 select a.id,a.name,a.element,a.power,'mythical'::text,a.species,a.art_seed,a.scientific_name,a.source_url
 from (select * from public.bf_crate_animal_pool where rarity='epic' limit 1) a
$test_pool$;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  prior_request uuid:=gen_random_uuid();
  next_request uuid:=gen_random_uuid();
  state_value jsonb;
  claim_result jsonb;
  retry_result jsonb;
  awarded_count integer;
begin
  assert public.bf_daily_spinner_reward_category(0)='common';
  assert public.bf_daily_spinner_reward_category(624)='common';
  assert public.bf_daily_spinner_reward_category(625)='uncommon';
  assert public.bf_daily_spinner_reward_category(1249)='uncommon';
  assert public.bf_daily_spinner_reward_category(1250)='rare';
  assert public.bf_daily_spinner_reward_category(2499)='rare';
  assert public.bf_daily_spinner_reward_category(2500)='epic';
  assert public.bf_daily_spinner_reward_category(3750)='legendary';
  assert public.bf_daily_spinner_reward_category(5000)='mythic';
  assert public.bf_daily_spinner_reward_category(6250)='variant';
  assert public.bf_daily_spinner_reward_category(7500)='cosmetic';
  assert public.bf_daily_spinner_reward_category(8749)='cosmetic';
  assert public.bf_daily_spinner_reward_category(8750)='coins_5000';
  assert public.bf_daily_spinner_reward_category(9599)='coins_5000';
  assert public.bf_daily_spinner_reward_category(9600)='coins_10000';
  assert public.bf_daily_spinner_reward_category(9999)='coins_10000';

  insert into auth.users(id,email,raw_user_meta_data)
  values(player_id,'spinner-cosmetic-'||player_id||'@game.test',
    jsonb_build_object('username','Spinner'||left(player_id::text,8)));
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();

  insert into public.bf_cosmetic_catalog(key,kind,name,symbol,exclusive)
  values('spinner-test-'||replace(player_id::text,'-',''),'sticker','Spinner Test Cosmetic','✦',false)
  on conflict do nothing;
  insert into public.bf_daily_spinner_claims(user_id,request_id,claimed_at,reward_category,receipt)
  values(player_id,prior_request,clock_timestamp()-interval '13 hours','common','{}'::jsonb);

  state_value:=public.bf_daily_spinner_state();
  assert (state_value->>'eligible')::boolean,
    format('All spinner outcomes should be eligible: %s',state_value->>'unavailable_reason');
  assert (state_value#>>'{card_pool_counts,uncommon}')::integer>0;
  assert (state_value->>'cosmetic_pool_count')::integer>0;

  execute $forced$
    create or replace function public.bf_random_int(p_limit integer)
    returns integer language plpgsql volatile set search_path=public,pg_temp as $forced_body$
    begin
      if p_limit=10000 then return 8000; end if;
      return 0;
    end
    $forced_body$
  $forced$;

  claim_result:=public.bf_daily_spinner_claim(next_request);
  assert claim_result#>>'{reward,kind}'='cosmetic';
  assert claim_result#>>'{reward,category}'='cosmetic';
  assert claim_result#>>'{reward,item,name}' is not null;
  assert claim_result#>>'{reward,item,key}' is not null;
  assert claim_result#>>'{reward,item,kind}' is not null;

  set constraints bf_cosmetic_items_source_daily_spinner_fkey immediate;
  select count(*) into awarded_count
  from public.bf_cosmetic_items
  where user_id=player_id and source_daily_spinner=next_request;
  assert awarded_count=1,'A cosmetic spin must grant exactly one inventory item';
  assert exists(
    select 1 from public.bf_cosmetic_items item
    join public.bf_cosmetic_catalog catalog on (catalog.key,catalog.kind)=(item.key,item.kind)
    where item.user_id=player_id and item.source_daily_spinner=next_request
      and not catalog.exclusive and catalog.key not in ('outline-black','outline-white')
  ),'Daily Spinner cosmetic draws must use the eligible non-exclusive catalog';

  retry_result:=public.bf_daily_spinner_claim(next_request);
  assert (retry_result->>'already_applied')::boolean,
    'A repeated request must return the original spinner receipt';
  select count(*) into awarded_count
  from public.bf_cosmetic_items
  where user_id=player_id and source_daily_spinner=next_request;
  assert awarded_count=1,'Retrying a cosmetic spin must not duplicate the inventory item';

  raise notice 'PASS: Daily Spinner splits Common/Uncommon odds, replaces 1,000 coins with cosmetics, and grants retry-safe eligible cosmetics.';
end
$test$;

rollback;
