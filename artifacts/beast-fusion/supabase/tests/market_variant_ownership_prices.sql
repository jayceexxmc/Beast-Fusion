\set ON_ERROR_STOP on
begin;
do $$
declare
  v_user uuid:='bfa67300-0000-0000-0000-000000000001';
  v_animal uuid;
  v_standard uuid;
  v_animated_label uuid;
  v_animated_gif uuid;
  v_state_definition text;
  v_purchase_definition text;
begin
  assert current_database()='beast_fusion_test','This regression must use its disposable local database';
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'market-variant-prices@game.test','{"username":"MarketVariantPricesQA"}');
  insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
  values('Market variant price parent','Air',1,'common','bird',673001)
  returning id into v_animal;
  perform set_config('request.jwt.claim.sub',v_user::text,true);

  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request)
  values('animal:'||v_animal::text,'Market Price Test Standard','test/market-standard.jpg',v_user,gen_random_uuid())
  returning id into v_standard;
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request)
  values('animal:'||v_animal::text,'Market Price Test Animated','test/market-animated.jpg',v_user,gen_random_uuid())
  returning id into v_animated_label;
  insert into public.bf_card_variants(parent_identity,label,image_path,created_by,create_request)
  values('animal:'||v_animal::text,'Market Price Test GIF','test/market-price.gif',v_user,gen_random_uuid())
  returning id into v_animated_gif;

  assert public.bf_market_variant_price(v_standard)=2500,
    'A standard variant not in the player collection costs 2,500 coins';
  assert public.bf_market_variant_price(v_animated_label)=10000,
    'Animated variants retain the 10,000-coin price';
  assert public.bf_market_variant_price(v_animated_gif)=10000,
    'GIF variants retain the 10,000-coin price';

  insert into public.cards(owner_id,name,element,power,category,rarity,standalone_variant_id)
  values(v_user,'Owned standard variant','Air',1,'Animal','common',v_standard);
  assert public.bf_market_variant_price(v_standard)=1250,
    'A standard variant already in the player collection costs 1,250 coins';

  insert into public.cards(owner_id,name,element,power,category,rarity,standalone_variant_id)
  values(v_user,'Owned animated variant','Air',1,'Animal','common',v_animated_label);
  assert public.bf_market_variant_price(v_animated_label)=10000,
    'The animated premium remains 10,000 coins for owned duplicates';

  select pg_get_functiondef('public.bf_market_state()'::regprocedure) into v_state_definition;
  select pg_get_functiondef('public.bf_market_purchase_variant(uuid)'::regprocedure) into v_purchase_definition;
  assert position('bf_market_variant_price(v.id),2500' in v_state_definition)>0,
    'Market state uses the correct default price for an empty slot';
  assert position('bf_market_variant_price(v.id)' in v_purchase_definition)>0,
    'The purchase RPC uses the same variant price helper';
  assert position('update public.cards set copies=copies+1' in v_purchase_definition)>0,
    'Duplicate variant purchases increment the existing card copy';
  assert (
    select position('2500' in pg_get_constraintdef(oid))>0
      and position('10000' in pg_get_constraintdef(oid))>0
    from pg_constraint
    where conrelid='public.bf_market_variant_purchases'::regclass
      and conname='bf_market_variant_purchases_amount_check'
  ),'Purchase receipts allow the new standard variant price while retaining the animated price';

  raise notice 'PASS: standard variants cost 2,500 new and 1,250 duplicate; animated variants remain 10,000.';
end
$$;
rollback;
