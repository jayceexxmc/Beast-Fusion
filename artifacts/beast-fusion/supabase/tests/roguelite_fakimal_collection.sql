\set ON_ERROR_STOP on
begin;
create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile set search_path=public,pg_temp as $$
declare v_bytes bytea; v_number bigint;
begin
  if p_limit=100 then return 0; end if;
  if p_limit=7777 then return 7776; end if;
  if p_limit<=0 then raise exception 'Invalid random limit'; end if;
  v_bytes:=public.bf_random_bytes(4);
  v_number:=get_byte(v_bytes,0)::bigint*16777216+get_byte(v_bytes,1)::bigint*65536
    +get_byte(v_bytes,2)::bigint*256+get_byte(v_bytes,3);
  return mod(v_number,p_limit)::integer;
end
$$;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_fakimal public.bf_fakimal_catalog;
  v_ability text;
  v_owned_card uuid;
  v_first_start jsonb;
  v_pack_result jsonb;
  v_awaiting_pack_result jsonb;
  v_second_start jsonb;
  v_run uuid;
  v_reward_card uuid;
  v_awaiting_reward_card uuid;
  v_card_count integer;
  v_deck_count integer;
  v_roster_count_before integer;
  v_roster_count_after integer;
  v_reward_copy_count integer;
  v_awaiting_count_before integer;
  v_awaiting_count_after integer;
  v_expected_copies integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,v_user::text||'@roguelite-fakimal.test','{"username":"Rogue Fakimal Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;

  select * into v_fakimal
  from public.bf_fakimal_catalog
  where rarity<>'one_of_one' and complex_ability_id is not null
    and coalesce(animated_image_path,still_image_path,image_path) is not null
  order by id limit 1;
  if v_fakimal.id is null then
    select ability.id into v_ability
    from public.bf_complex_ability_catalog ability
    where not exists(
      select 1 from public.bf_fakimal_catalog assigned
      where assigned.complex_ability_id=ability.id
    )
    order by ability.id limit 1;
    if v_ability is null then
      raise exception 'An unused ability is required to create an eligible Fakimal fixture.';
    end if;
    insert into public.bf_fakimal_catalog(
      name,element,power,rarity,complex_ability_id,image_path,created_by,create_request
    ) values(
      'Roguelite Collection Test Fakimal','Air',4,'rare',v_ability,
      'test/roguelite-collection-fakimal.webp',v_user,gen_random_uuid()
    ) returning * into v_fakimal;
  end if;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,copies,fakimal_catalog_id,
    complex_ability_id,image_path,description
  ) values(
    v_user,v_fakimal.name,v_fakimal.element,v_fakimal.power,'Fakimal',v_fakimal.rarity,2,
    v_fakimal.id,v_fakimal.complex_ability_id,
    'shared:'||coalesce(v_fakimal.animated_image_path,v_fakimal.still_image_path,v_fakimal.image_path),
    'Roguelite Fakimal persistence test.'
  ) returning id into v_owned_card;

  v_first_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_first_start#>>'{run,id}')::uuid;
  select count(*)::integer into v_card_count
  from jsonb_array_elements(v_first_start#>'{run,obtained_cards}') card
  where card->>'source_card_id'=v_owned_card::text;
  select count(*)::integer into v_deck_count
  from jsonb_array_elements(v_first_start#>'{run,deck}') card
  where card->>'source_card_id'=v_owned_card::text;
  if v_card_count<>2 or v_deck_count<>0 then
    raise exception 'Owned Fakimal copies must enter the run roster without changing its starting deck.';
  end if;

  select cardinality(obtained_card_ids) into v_roster_count_before
  from public.bf_complex_roguelite_runs where id=v_run;
  v_pack_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins');
  v_reward_card:=(v_pack_result#>>'{purchase,card,id}')::uuid;
  select cardinality(obtained_card_ids) into v_roster_count_after
  from public.bf_complex_roguelite_runs where id=v_run;
  select count(*)::integer into v_reward_copy_count
  from public.bf_complex_roguelite_runs run
  cross join lateral unnest(run.obtained_card_ids) owned(card_id)
  where run.id=v_run and owned.card_id=v_reward_card;
  if v_roster_count_after<>v_roster_count_before+1 or v_reward_copy_count=0 then
    raise exception 'A Fakimal pack earned during an active run must join that run roster.';
  end if;

  update public.bf_complex_roguelite_runs set status='awaiting_life' where id=v_run;
  select cardinality(obtained_card_ids) into v_awaiting_count_before
  from public.bf_complex_roguelite_runs where id=v_run;
  v_awaiting_pack_result:=public.bf_buy_fakimal_pack(gen_random_uuid(),'coins');
  v_awaiting_reward_card:=(v_awaiting_pack_result#>>'{purchase,card,id}')::uuid;
  select cardinality(obtained_card_ids) into v_awaiting_count_after
  from public.bf_complex_roguelite_runs where id=v_run;
  if v_awaiting_count_after<>v_awaiting_count_before+1
    or not exists(select 1 from public.bf_complex_roguelite_runs
      where id=v_run and v_awaiting_reward_card=any(obtained_card_ids)) then
    raise exception 'Fakimals earned while awaiting a life must join that run roster.';
  end if;

  select copies into v_expected_copies from public.cards where id=v_owned_card;
  update public.bf_complex_roguelite_runs set status='complete' where id=v_run;
  v_second_start:=public.bf_roguelite_start(gen_random_uuid());
  select count(*)::integer into v_card_count
  from jsonb_array_elements(v_second_start#>'{run,obtained_cards}') card
  where card->>'source_card_id'=v_owned_card::text;
  if v_card_count<>v_expected_copies or not exists(
    select 1 from jsonb_array_elements(v_second_start#>'{run,obtained_cards}') card
    where card->>'source_card_id'=v_reward_card::text
  ) then
    raise exception 'Fakimals from the account collection must be usable in later Rogue Runs.';
  end if;
end
$test$;

rollback;
