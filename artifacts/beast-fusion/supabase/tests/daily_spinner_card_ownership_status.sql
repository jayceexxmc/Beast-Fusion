\set ON_ERROR_STOP on
begin;
set local statement_timeout = '60s';

create or replace function public.bf_completion_animal_pool(p_user uuid)
returns setof public.bf_crate_animal_pool
language sql stable security definer set search_path=public,pg_temp as $test_pool$
  with source as (
    select id,name,element,power,species,art_seed,scientific_name,source_url
    from public.bf_animal_catalog
    where id = nullif(current_setting('test.daily_spinner_card_id',true),'')::uuid
    order by id
    limit 1
  )
  select source.id,source.name,source.element,source.power,rarities.rarity,
    source.species,source.art_seed,source.scientific_name,source.source_url
  from source
  cross join (values
    ('common'::text),('uncommon'::text),('rare'::text),('epic'::text),('legendary'::text),('mythical'::text)
  ) rarities(rarity)
$test_pool$;

create or replace function public.bf_random_int(p_limit integer)
returns integer
language sql volatile set search_path=public,pg_temp as $forced_roll$
  select 0
$forced_roll$;

do $test$
declare
  free_user uuid := gen_random_uuid();
  paid_user uuid := gen_random_uuid();
  free_first_request uuid := gen_random_uuid();
  free_second_request uuid := gen_random_uuid();
  free_first jsonb;
  free_second jsonb;
  free_retry jsonb;
  paid_first jsonb;
  paid_second jsonb;
  prior_catalog_card uuid;
  test_animal_id uuid;
  already_owned boolean;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (free_user,'spinner-status-free-'||free_user||'@game.test',jsonb_build_object('username','Spinner'||left(free_user::text,8))),
    (paid_user,'spinner-status-paid-'||paid_user||'@game.test',jsonb_build_object('username','Spinner'||left(paid_user::text,8)));
  perform set_config('request.jwt.claim.sub',free_user::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',paid_user::text,true);
  perform public.initialize_profile();

  select animal.id into test_animal_id
  from public.bf_animal_catalog animal
  where not exists (
    select 1 from public.cards existing_card
    where existing_card.source_catalog_id=animal.id and existing_card.copies>0
  )
  order by animal.id
  limit 1;
  assert test_animal_id is not null, 'The fixture requires one catalog animal no player currently owns';
  update public.bf_animal_catalog
  set name='Spinner Status Test Animal'
  where id=test_animal_id;
  perform set_config('test.daily_spinner_card_id',test_animal_id::text,true);
  select exists (
    select 1 from public.cards existing_card
    where existing_card.owner_id=free_user
      and existing_card.source_catalog_id=test_animal_id
      and existing_card.copies>0
  ) into already_owned;
  assert not already_owned, 'The free-spin test animal must be unowned before the first spin';
  assert public.bf_daily_spinner_reward_category(0) = 'common';
  assert (select count(distinct rarity) from public.bf_completion_animal_pool(free_user)
    where rarity in ('common','uncommon','rare','epic','legendary','mythical')) = 6,
    'The test pool must satisfy the spinner’s rarity-eligibility check';

  perform set_config('request.jwt.claim.sub',free_user::text,true);
  free_first := public.bf_daily_spinner_claim(free_first_request);
  assert free_first#>>'{reward,kind}' = 'card';
  assert free_first#>>'{reward,card,source_catalog_id}' = test_animal_id::text,
    format('The controlled test pool must award its only Common animal: %s', free_first);
  assert (free_first#>>'{reward,is_new}')::boolean,
    format('The first Daily Spinner copy must be labeled new: target=%s receipt=%s', test_animal_id, free_first);
  prior_catalog_card := (free_first#>>'{reward,card,source_catalog_id}')::uuid;
  assert prior_catalog_card is not null;

  update public.bf_daily_spinner_claims
  set claimed_at = clock_timestamp() - interval '13 hours'
  where user_id=free_user and request_id=free_first_request;
  free_second := public.bf_daily_spinner_claim(free_second_request);
  assert free_second#>>'{reward,card,source_catalog_id}' = prior_catalog_card::text;
  assert not (free_second#>>'{reward,is_new}')::boolean,
    'A later copy of an already-owned card must be labeled duplicate';
  free_retry := public.bf_daily_spinner_claim(free_second_request);
  assert (free_retry->>'already_applied')::boolean
    and not (free_retry#>>'{reward,is_new}')::boolean,
    'Retrying a duplicate claim must preserve its original ownership status';

  perform set_config('request.jwt.claim.sub',paid_user::text,true);
  paid_first := public.bf_paid_spinner_award_card(paid_user,'common');
  paid_second := public.bf_paid_spinner_award_card(paid_user,'common');
  assert (paid_first->>'is_new')::boolean,
    'The first paid spinner copy must be labeled new';
  assert not (paid_second->>'is_new')::boolean,
    'A later paid spinner copy must be labeled duplicate';

  raise notice 'PASS: free and paid Daily Spinner card receipts accurately distinguish new and duplicate cards.';
end
$test$;

rollback;
