\set ON_ERROR_STOP on
begin;
do $$
declare
  v_user uuid:='bfa67200-0000-0000-0000-000000000001';
  v_rarity text;
  v_new_price bigint;
  v_duplicate_price bigint;
  v_catalog_id uuid;
  v_at timestamptz:='2026-11-18 12:00:00 America/New_York';
begin
  assert current_database()='beast_fusion_test','This regression must use its disposable local database';
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'market-prices@game.test','{"username":"MarketPricesQA"}');

  for v_rarity,v_new_price,v_duplicate_price in
    select * from (values
      ('common'::text,50::bigint,25::bigint),
      ('uncommon'::text,100::bigint,50::bigint),
      ('rare'::text,500::bigint,250::bigint),
      ('epic'::text,1000::bigint,500::bigint),
      ('legendary'::text,2000::bigint,800::bigint),
      ('mythical'::text,5000::bigint,2000::bigint)
    ) as prices(rarity,new_price,duplicate_price)
  loop
    insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
    values('Market price fixture '||v_rarity,'Air',1,v_rarity,'bird',672000+array_position(
      array['common','uncommon','rare','epic','legendary','mythical']::text[],v_rarity
    ))
    returning id into v_catalog_id;

    assert public.bf_market_card_price(v_user,v_catalog_id,v_rarity,v_at)=v_new_price,
      format('%s new-card price should be %s',v_rarity,v_new_price);

    insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id)
    values(v_user,'Owned fixture '||v_rarity,'Air',1,'Animal',v_rarity,v_catalog_id);
    assert public.bf_market_card_price(v_user,v_catalog_id,v_rarity,v_at)=v_duplicate_price,
      format('%s duplicate price should be %s',v_rarity,v_duplicate_price);
  end loop;

  insert into public.bf_market_purchases(
    user_id,period_start,rarity,catalog_id,card_id,request_id,amount,card_snapshot
  )
  select v_user,'2026-11-18 10:00:00 America/New_York'::timestamptz,'mythical',
    v_catalog_id,null::uuid,gen_random_uuid(),5000,'{}'::jsonb
  from public.bf_animal_catalog where name='Market price fixture mythical'
  union all
  select v_user,'2026-11-18 11:00:00 America/New_York'::timestamptz,'mythical',
    v_catalog_id,null::uuid,gen_random_uuid(),10000,'{}'::jsonb
  from public.bf_animal_catalog where name='Market price fixture mythical';

  assert public.bf_market_card_price(v_user,v_catalog_id,'mythical',v_at)=8000,
    'Owned Mythic copies double after each Mythic purchase that day';
  assert public.bf_market_card_price(v_user,v_catalog_id,'mythical','2026-11-19 12:00:00 America/New_York')=2000,
    'Mythic daily scaling resets at Eastern midnight';
  assert position('bf_market_card_price(uid,animal.id,tier.rarity,t)' in
    pg_get_functiondef('public.bf_market_state_before_variant_slot()'::regprocedure))>0,
    'Market state must use the ownership-aware price helper';
  assert position('bf_market_card_price(uid,template.id,p_rarity,t)' in
    pg_get_functiondef('public.bf_market_purchase(uuid,text)'::regprocedure))>0,
    'Purchases must use the same ownership-aware price helper';

  raise notice 'PASS: new and duplicate Market Hub prices match all rarity tiers; Mythic prices double daily and reset at Eastern midnight.';
end
$$;
rollback;
