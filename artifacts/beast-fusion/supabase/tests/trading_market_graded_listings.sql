\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_seller uuid:=gen_random_uuid();
  v_buyer uuid:=gen_random_uuid();
  v_template public.cards;
  v_protected_template public.cards;
  v_trade_card public.cards;
  v_protected_card public.cards;
  v_trade_grade uuid;
  v_protected_grade uuid;
  v_trophy uuid;
  v_offer_trophy uuid;
  v_market jsonb;
  v_result jsonb;
  v_preview jsonb;
  v_listing uuid;
  v_refund_listing uuid;
  v_offer uuid;
  v_buyer_message uuid;
  v_seller_message uuid;
  v_seller_balance bigint;
  v_buyer_trophy_quantity integer;
  v_buyer_trophy_invaluable integer;
  v_buyer_trophy_monochrome integer;
begin
  insert into auth.users(id,email,created_at,raw_user_meta_data)
  values
    (v_seller,v_seller::text||'@graded-trade.test',clock_timestamp()-interval '10 days','{"username":"GradedTradeSeller"}'),
    (v_buyer,v_buyer::text||'@graded-trade.test',clock_timestamp()-interval '10 days','{"username":"GradedTradeBuyer"}');

  perform set_config('request.jwt.claim.sub',v_seller::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_seller,'is_anonymous',false)::text,true);
  perform public.initialize_profile();
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform set_config('bf.card_xp_suppressed','true',true);
  select balance into v_seller_balance from public.bf_wallets where user_id=v_seller;
  v_seller_balance:=coalesce(v_seller_balance,0);
  select id into v_trophy from public.bf_trophy_catalog where is_public and active order by id limit 1;
  select id into v_offer_trophy from public.bf_trophy_catalog
   where is_public and active and id<>v_trophy order by id limit 1;
  assert v_trophy is not null and v_offer_trophy is not null,
    'The test database needs two public trophies to verify both trade directions';
  insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)
  values(v_seller,v_trophy,3,1,1)
  on conflict(user_id,trophy_id) do update set quantity=excluded.quantity,
    invaluable_quantity=excluded.invaluable_quantity,monochrome_quantity=excluded.monochrome_quantity;
  insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)
  values(v_seller,v_offer_trophy,1,0,0)
  on conflict(user_id,trophy_id) do update set quantity=excluded.quantity,
    invaluable_quantity=excluded.invaluable_quantity,monochrome_quantity=excluded.monochrome_quantity;

  select * into v_template
  from public.cards c
  where c.category='Animal' and c.source_catalog_id is not null
    and c.shared_image_path is not null and not c.is_golden and not c.is_monochrome
  order by c.id limit 1;
  assert v_template.id is not null, 'The test database needs a shared catalog card with artwork';
  select * into v_protected_template
  from public.cards c
  where c.category='Animal' and c.source_catalog_id is not null
    and c.shared_image_path is not null and not c.is_golden and not c.is_monochrome
    and c.source_catalog_id is distinct from v_template.source_catalog_id
  order by c.id limit 1;
  assert v_protected_template.id is not null, 'The test database needs a second shared catalog card';

  insert into public.cards(owner_id,name,image_path,element,power,category,description,recipe,copies,crop_x,crop_y,
    secondary_element,rarity,source_catalog_id,species,art_seed,discovery_identity,shared_name,shared_image_path,
    fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome)
  values(v_seller,v_template.name,v_template.image_path,v_template.element,v_template.power,v_template.category,
    v_template.description,v_template.recipe,2,v_template.crop_x,v_template.crop_y,v_template.secondary_element,
    v_template.rarity,v_template.source_catalog_id,v_template.species,v_template.art_seed,v_template.discovery_identity,
    v_template.shared_name,v_template.shared_image_path,v_template.fusion_duplicate_confirmed,
    v_template.tertiary_element,false,false)
  returning * into v_trade_card;
  insert into public.bf_card_grades(card_id,owner_id,grade,grade_status)
  values(v_trade_card.id,v_seller,8,'graded')
  returning id into v_trade_grade;

  insert into public.cards(owner_id,name,image_path,element,power,category,description,recipe,copies,crop_x,crop_y,
    secondary_element,rarity,source_catalog_id,species,art_seed,discovery_identity,shared_name,shared_image_path,
    fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome)
  values(v_seller,v_protected_template.name,v_protected_template.image_path,v_protected_template.element,v_protected_template.power,v_protected_template.category,
    v_protected_template.description,v_protected_template.recipe,1,v_protected_template.crop_x,v_protected_template.crop_y,v_protected_template.secondary_element,
    v_protected_template.rarity,v_protected_template.source_catalog_id,v_protected_template.species,v_protected_template.art_seed,v_protected_template.discovery_identity,
    v_protected_template.shared_name,v_protected_template.shared_image_path,v_protected_template.fusion_duplicate_confirmed,
    v_protected_template.tertiary_element,false,false)
  returning * into v_protected_card;
  insert into public.bf_card_grades(card_id,owner_id,grade,grade_status)
  values(v_protected_card.id,v_seller,6,'graded')
  returning id into v_protected_grade;

  v_market:=public.bf_trade_market_state();
  assert exists(select 1 from jsonb_array_elements(v_market#>'{inventory,graded_cards}') item
    where item->>'id'=v_trade_grade::text),
    'A graded copy with an extra physical copy should be available to list';
  assert exists(select 1 from jsonb_array_elements(v_market#>'{inventory,graded_cards}') item
    where item->>'id'=v_protected_grade::text),
    'A graded card should be tradable even when it is the only copy';
  assert exists(select 1 from jsonb_array_elements(v_market#>'{inventory,trophies}') item
    where item->>'id'=v_trophy::text),
    'The seller should be able to offer public trophies in a trade';

  v_result:=public.bf_trade_market_action('create_listing',jsonb_build_object(
    'request_id',gen_random_uuid(),
    'title','Graded card trade test',
    'description','',
    'assets',jsonb_build_object(
      'graded_cards',jsonb_build_array(jsonb_build_object('id',v_trade_grade,'quantity',1)),
      'trophies',jsonb_build_array(jsonb_build_object(
        'id',v_trophy,'quantity',2,'invaluable_quantity',1,'monochrome_quantity',1
      ))
    )
  ));
  v_listing:=(v_result->>'listing_id')::uuid;
  assert v_listing is not null, 'A listing containing a tradeable graded card should publish';
  assert exists(select 1 from public.bf_trade_listings l
    where l.id=v_listing and l.assets->'graded_cards' @> jsonb_build_array(jsonb_build_object('id',v_trade_grade))),
    'Published listing should retain the graded copy identity';

  perform set_config('request.jwt.claim.sub',v_buyer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_buyer,'is_anonymous',false)::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_buyer,1000)
  on conflict(user_id) do update set balance=excluded.balance;
  select coalesce(quantity,0),coalesce(invaluable_quantity,0),coalesce(monochrome_quantity,0)
    into v_buyer_trophy_quantity,v_buyer_trophy_invaluable,v_buyer_trophy_monochrome
    from public.bf_player_trophies where user_id=v_buyer and trophy_id=v_trophy;
  v_buyer_trophy_quantity:=coalesce(v_buyer_trophy_quantity,0);
  v_buyer_trophy_invaluable:=coalesce(v_buyer_trophy_invaluable,0);
  v_buyer_trophy_monochrome:=coalesce(v_buyer_trophy_monochrome,0);
  insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)
  values(v_buyer,v_offer_trophy,3,1,1)
  on conflict(user_id,trophy_id) do update set quantity=excluded.quantity,
    invaluable_quantity=excluded.invaluable_quantity,monochrome_quantity=excluded.monochrome_quantity;
  v_preview:=public.bf_trade_card_art_preview(v_trade_card.id);
  assert v_preview->>'is_owner'='false', 'A buyer should be allowed to preview card art from a graded-card listing';
  assert v_preview->>'shared_image_path'=v_trade_card.shared_image_path,
    'A graded-card listing preview should return the shared card artwork path';
  v_result:=public.bf_trade_market_action('make_offer',jsonb_build_object(
    'request_id',gen_random_uuid(),
    'listing_id',v_listing,
    'assets',jsonb_build_object(
      'coins',25,
      'trophies',jsonb_build_array(jsonb_build_object(
        'id',v_offer_trophy,'quantity',2,'invaluable_quantity',1,'monochrome_quantity',1
      ))
    )
  ));
  v_offer:=(v_result->>'offer_id')::uuid;
  assert v_offer is not null, 'The buyer should be able to offer coins for a graded-card listing';
  assert (select balance from public.bf_wallets where user_id=v_buyer)=975,
    'The buyer offer should place the offered coins in escrow';

  perform set_config('request.jwt.claim.sub',v_seller::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_seller,'is_anonymous',false)::text,true);
  perform public.bf_trade_market_action('accept_offer',jsonb_build_object(
    'request_id',gen_random_uuid(),
    'offer_id',v_offer
  ));
  assert exists(select 1 from public.bf_trade_listings where id=v_listing and status='completed')
    and exists(select 1 from public.bf_trade_offers where id=v_offer and status='accepted'),
    'Accepting a trade should prepare both players’ Inbox deliveries';
  perform set_config('request.jwt.claim.sub',v_buyer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_buyer,'is_anonymous',false)::text,true);
  select id into v_buyer_message from public.bf_inbox_messages
   where target_id=v_buyer and request_payload->>'kind'='trade_delivery'
     and request_payload->>'offer_id'=v_offer::text;
  assert v_buyer_message is not null, 'The buyer should receive an Inbox delivery message';
  perform public.bf_trade_claim_delivery(v_buyer_message,v_buyer);
  assert exists(select 1 from public.bf_card_grades
    where id=v_trade_grade and owner_id=v_buyer and trade_escrow_id is null),
    'Claiming the trade should transfer the single graded copy to the buyer';
  assert (select copies from public.cards where id=v_trade_card.id and owner_id=v_seller)=1,
    'The seller should retain their remaining ungraded copy after the buyer claims';
  assert exists(select 1 from public.bf_player_trophies
    where user_id=v_buyer and trophy_id=v_trophy
      and quantity=v_buyer_trophy_quantity+2
      and invaluable_quantity=v_buyer_trophy_invaluable+1
      and monochrome_quantity=v_buyer_trophy_monochrome+1),
    'The buyer should receive the seller’s standard, invaluable, and monochrome trophy copies';

  perform set_config('request.jwt.claim.sub',v_seller::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_seller,'is_anonymous',false)::text,true);
  select id into v_seller_message from public.bf_inbox_messages
   where target_id=v_seller and request_payload->>'kind'='trade_delivery'
     and request_payload->>'offer_id'=v_offer::text;
  assert v_seller_message is not null, 'The seller should receive an Inbox delivery message';
  perform public.bf_trade_claim_delivery(v_seller_message,v_seller);
  assert exists(select 1 from public.bf_player_trophies
    where user_id=v_seller and trophy_id=v_offer_trophy
      and quantity=3 and invaluable_quantity=1 and monochrome_quantity=1),
    'The seller should receive the buyer’s offered trophy copies and finishes';
  assert (select balance from public.bf_wallets where user_id=v_seller)=v_seller_balance+25,
    'The seller should receive the buyer’s escrowed coins when claiming the trade';
  assert not exists(select 1 from public.bf_trade_escrow where listing_id=v_listing or offer_id=v_offer),
    'Both Inbox claims should fully settle and clear the trade escrow';

  v_result:=public.bf_trade_market_action('create_listing',jsonb_build_object(
    'request_id',gen_random_uuid(),
    'title','Single-copy graded trade test',
    'description','',
    'assets',jsonb_build_object('graded_cards',jsonb_build_array(jsonb_build_object('id',v_protected_grade,'quantity',1)))
  ));
  v_refund_listing:=(v_result->>'listing_id')::uuid;
  assert v_refund_listing is not null, 'A single-copy graded card should be accepted into a listing';

  perform set_config('request.jwt.claim.sub',v_buyer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_buyer,'is_anonymous',false)::text,true);
  v_result:=public.bf_trade_market_action('make_offer',jsonb_build_object(
    'request_id',gen_random_uuid(),
    'listing_id',v_refund_listing,
    'assets',jsonb_build_object('coins',100)
  ));
  v_offer:=(v_result->>'offer_id')::uuid;
  assert v_offer is not null, 'The buyer should be able to make an offer on the single-copy graded listing';
  assert (select balance from public.bf_wallets where user_id=v_buyer)=875,
    'The second offer should be held before the seller withdraws the listing';

  perform set_config('request.jwt.claim.sub',v_seller::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_seller,'is_anonymous',false)::text,true);
  v_result:=public.bf_trade_market_action('withdraw_listing',jsonb_build_object(
    'request_id',gen_random_uuid(),
    'listing_id',v_refund_listing
  ));
  assert v_result->>'message' like '%refunded%',
    'The withdrawal result should confirm pending offers were refunded';
  assert (select balance from public.bf_wallets where user_id=v_buyer)=975,
    'Withdrawing the listing should refund the buyer offer';
  assert exists(select 1 from public.bf_trade_offers where id=v_offer and status='cancelled' and settled_at is not null),
    'Pending offers should be marked cancelled after their escrow is returned';
  assert not exists(select 1 from public.bf_trade_escrow where offer_id=v_offer or listing_id=v_refund_listing),
    'Neither the buyer offer nor withdrawn listing should retain escrow';
  assert exists(select 1 from public.bf_card_grades
    where id=v_protected_grade and owner_id=v_seller and trade_escrow_id is null),
    'The single graded copy should return to the seller when they withdraw the listing';
  assert (select status from public.bf_trade_listings where id=v_refund_listing)='withdrawn',
    'The listing should be withdrawn only after refunding pending offers';
  v_market:=public.bf_trade_market_state();
  assert not exists(select 1 from jsonb_array_elements(v_market->'my_listings') item
    where item->>'id'=v_refund_listing::text),
    'Withdrawn listings should not be returned to the player-facing history';

  raise notice 'PASS: single-copy graded trades, bidirectional trophy settlement, offer refunds on withdrawal, and withdrawn-history filtering';
end
$test$;

rollback;
