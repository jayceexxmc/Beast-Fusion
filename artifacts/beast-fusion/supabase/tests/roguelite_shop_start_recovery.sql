\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_ability text;
  v_card_id uuid;
  v_long_source uuid;
  v_granted_id uuid;
  v_art_path text;
  v_long_name text;
  v_start jsonb;
  v_purchase jsonb;
  v_purchase_replay jsonb;
  v_latest_draft_pack jsonb;
  v_battle jsonb;
  v_setup jsonb;
  v_match uuid;
  v_run uuid;
  v_shop_request uuid:=gen_random_uuid();
  v_before integer;
  v_draw_count integer;
  v_event_amount integer;
  v_distinct_ids integer;
  v_distinct_sources integer;
  v_source_id uuid;
  i integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-shop-start-'||v_user||'@test.invalid','{"username":"RogueShopQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,5000)
    on conflict(user_id) do update set balance=5000;

  select id into v_ability from public.bf_complex_ability_catalog
  where not fakimal_only order by id limit 1;
  if v_ability is null then raise exception 'Complex Mode ability fixtures are missing'; end if;

  insert into public.bf_shared_defaults(identity,retired,exclusive)
  select 'animal:'||a.id::text,true,false
  from public.bf_animal_catalog a
  on conflict(identity) do update set retired=true,exclusive=false;

  for i in 1..64 loop
    insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed,complex_ability_id)
    values('Roguelite shop art fixture '||i||' '||left(gen_random_uuid()::text,8),
      'Air',3,
      (array['common','uncommon','rare','epic','legendary'])[((i-1)%5)+1],
      'test animal',629000+i,
      (select id from public.bf_complex_ability_catalog
       where not fakimal_only order by id
       offset ((i-1)%(select count(*) from public.bf_complex_ability_catalog where not fakimal_only)) limit 1))
    returning id into v_card_id;
    v_art_path:='test/roguelite-shop-art-'||v_card_id::text||'.webp';
    insert into public.bf_shared_defaults(identity,image_path,retired,exclusive)
      values('animal:'||v_card_id::text,v_art_path,false,false)
      on conflict(identity) do update set image_path=excluded.image_path,retired=false,exclusive=false;
    insert into storage.objects(id,bucket_id,name,metadata,owner_id)
      values(gen_random_uuid(),'catalog-art',v_art_path,'{}'::jsonb,null);
  end loop;

  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed,complex_ability_id)
  values('Roguelite Extremely Long Card Name Used To Verify The Database Limit',
    'Earth',4,'uncommon','test animal',629099,v_ability)
  returning id into v_long_source;
  v_art_path:='test/roguelite-shop-long-name-'||v_long_source::text||'.webp';
  insert into public.bf_shared_defaults(identity,image_path,retired,exclusive)
    values('animal:'||v_long_source::text,v_art_path,false,false);
  insert into storage.objects(id,bucket_id,name,metadata,owner_id)
    values(gen_random_uuid(),'catalog-art',v_art_path,'{}'::jsonb,null);
  v_granted_id:=public.bf_roguelite_grant_card(v_user,v_long_source);
  select name into v_long_name from public.cards where id=v_granted_id;
  if length(v_long_name)>40 then
    raise exception 'Granting a long catalog name did not fit the player card name limit';
  end if;

  for v_source_id in
    select id from public.bf_active_animal_catalog
    where name like 'Roguelite shop art fixture %'
    order by id limit 16
  loop
    perform public.bf_roguelite_grant_card(v_user,v_source_id);
  end loop;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  select balance into v_before from public.bf_wallets where user_id=v_user;
  if v_before<1000 then
    raise exception 'The test player should be able to afford a Draft Pack after entry, found %',v_before;
  end if;

  v_purchase:=public.bf_roguelite_action(v_shop_request,'buy_shop_item',
    jsonb_build_object('item_id','draft_pack_16'));
  if jsonb_array_length(v_purchase->'draft_pack')<>16 then
    raise exception 'Shop purchase did not return the 16 cards to reveal';
  end if;
  select count(distinct card->>'id') into v_distinct_ids
  from jsonb_array_elements(v_purchase->'draft_pack') card;
  select count(distinct c.source_catalog_id) into v_distinct_sources
  from jsonb_array_elements(v_purchase->'draft_pack') card
  join public.cards c on c.id=(card->>'id')::uuid;
  if v_distinct_ids<>16 or v_distinct_sources<>16 then
    raise exception 'Draft Pack returned % card IDs and % distinct animals',v_distinct_ids,v_distinct_sources;
  end if;
  v_latest_draft_pack:=public.bf_roguelite_latest_draft_pack();
  if v_latest_draft_pack->>'request_id'<>v_shop_request::text
    or v_latest_draft_pack->'draft_pack' is distinct from v_purchase->'draft_pack' then
    raise exception 'Reload recovery did not return the exact purchased 16-card Draft Pack';
  end if;
  if exists(
    select 1 from jsonb_array_elements(v_purchase->'draft_pack') card
    where coalesce(card->>'image_path','') not like 'shared:%'
  ) then raise exception 'Shop Draft Pack included a card without usable published artwork'; end if;
  if not exists(
    select 1 from jsonb_array_elements(v_purchase->'run'->'shop') offer
    where offer->>'id'='draft_pack_16' and (offer->>'purchased')::boolean
  ) then raise exception 'Shop did not mark the Draft Pack as purchased'; end if;

  v_purchase_replay:=public.bf_roguelite_action(v_shop_request,'buy_shop_item',
    jsonb_build_object('item_id','draft_pack_16'));
  if v_purchase_replay->'draft_pack' is distinct from v_purchase->'draft_pack' then
    raise exception 'Retrying a Draft Pack purchase changed the revealed cards';
  end if;
  select count(*),coalesce(sum(amount),0) into v_draw_count,v_event_amount from public.bf_coin_events
    where user_id=v_user and event_key=('roguelite-purchase:'||v_shop_request::text);
  if v_draw_count<>1 or v_event_amount<>-1000 then
    raise exception 'Draft Pack created % coin events totaling % instead of one 1,000-coin charge',
      v_draw_count,v_event_amount;
  end if;

  v_battle:=public.bf_roguelite_prepare_battle(gen_random_uuid());
  v_match:=(v_battle->'battle'->>'match_id')::uuid;
  v_setup:=public.bf_roguelite_battle_setup(v_user,v_match);
  if jsonb_array_length(v_setup->'opponent_deck')<>16
    or coalesce(v_setup->>'opponent_avatar_path','')='' then
    raise exception 'Prepared battle is missing its opponent deck or animal avatar';
  end if;

  raise notice 'PASS: the coin Draft Pack returns 16 distinct art-backed cards, replays idempotently, and Roguelite battle setup resolves its bot avatar.';
end
$test$;
rollback;
