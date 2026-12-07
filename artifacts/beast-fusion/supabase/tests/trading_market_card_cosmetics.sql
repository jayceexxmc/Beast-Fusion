\set ON_ERROR_STOP on
begin;

do $test$
declare
 v_seller uuid:=gen_random_uuid();
 v_buyer uuid:=gen_random_uuid();
 v_template public.cards;
 v_card public.cards;
 v_listing uuid;
 v_item uuid;
 v_cosmetic_key text;
 v_result jsonb;
 v_snapshot jsonb;
 v_error text;
 v_target_card uuid;
 v_before_buyer_copies integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(v_seller,v_seller::text||'@trade-cosmetics.test','{"username":"TradeCosmeticsSeller"}');
 insert into auth.users(id,email,raw_user_meta_data)
 values(v_buyer,v_buyer::text||'@trade-cosmetics.test','{"username":"TradeCosmeticsBuyer"}');

 perform set_config('request.jwt.claim.sub',v_seller::text,true);
 perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',v_buyer::text,true);
 perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',v_seller::text,true);
 perform set_config('bf.golden_roll_suppressed','on',true);
 perform set_config('bf.card_xp_suppressed','true',true);

 select * into v_template
 from public.cards c
 where c.category='Animal' and c.source_catalog_id is not null
  and not c.is_golden and not c.is_monochrome
 order by c.id limit 1;
 assert v_template.id is not null, 'Test database should contain a catalog card template';
 insert into public.cards(owner_id,name,image_path,element,power,category,description,recipe,copies,crop_x,crop_y,
  secondary_element,rarity,source_catalog_id,species,art_seed,discovery_identity,shared_name,shared_image_path,
  fusion_duplicate_confirmed,tertiary_element,is_golden,is_monochrome)
 values(v_seller,v_template.name,v_template.image_path,v_template.element,v_template.power,v_template.category,
  v_template.description,v_template.recipe,3,v_template.crop_x,v_template.crop_y,v_template.secondary_element,
  v_template.rarity,v_template.source_catalog_id,v_template.species,v_template.art_seed,v_template.discovery_identity,
  v_template.shared_name,v_template.shared_image_path,v_template.fusion_duplicate_confirmed,
  v_template.tertiary_element,false,false)
 returning * into v_card;

 select key into v_cosmetic_key
 from public.bf_cosmetic_catalog
 where kind='border'
 order by key limit 1;
 assert v_cosmetic_key is not null, 'Test catalog should contain a card border';
 insert into public.bf_cosmetic_items(user_id,key,kind,card_id,source_exploration)
 values(v_seller,v_cosmetic_key,'border',v_card.id,gen_random_uuid())
 returning id into v_item;
 perform public.bf_cosmetic_set_free_outline(v_card.id,'outline-white');

 insert into public.bf_trade_listings(seller_id,title,buyer_id)
 values(v_seller,'Card cosmetic return test',v_buyer)
 returning id into v_listing;
 v_result:=public.bf_trade_hold_bundle(
  v_seller,
  jsonb_build_object('cards',jsonb_build_array(jsonb_build_object('id',v_card.id,'quantity',1))),
  v_listing,null,false
 );
 assert v_result->'cards'->0->'cosmetics'->>'border'=v_cosmetic_key,
  'Market bundle should snapshot the equipped border';
 assert v_result->'cards'->0->'cosmetics'->>'name_outline'='outline-white',
  'Market bundle should snapshot the free outline';
 select snapshot into v_snapshot from public.bf_trade_escrow
  where listing_id=v_listing and asset_type='card';
 assert v_snapshot->'cosmetic_item_ids' @> jsonb_build_array(v_item),
  'Escrow should retain the identity of the equipped inventory item';

 v_error:=null;
 begin
  perform public.bf_cosmetic_move(v_item,null);
 exception when others then
  v_error:=sqlerrm;
 end;
 assert v_error like 'Card cosmetics are locked while the card is in a trade%',
  'Equipped cosmetics should not be removable while their card is escrowed';
 v_error:=null;
 begin
  perform public.bf_cosmetic_set_free_outline(v_card.id,'outline-black');
 exception when others then
  v_error:=sqlerrm;
 end;
 assert v_error like 'Card cosmetics are locked while the card is in a trade%',
  'Free outlines should not be replaceable while their card is escrowed';

 perform public.bf_trade_settle(v_listing,null,false,null);
 assert (select copies=3 from public.cards where id=v_card.id),
  'Withdrawing should return the card copy';
 assert (select user_id=v_seller and card_id=v_card.id
  from public.bf_cosmetic_items where id=v_item),
  'Withdrawing should leave the cosmetic attached to the seller card';
 assert (select key='outline-white' from public.bf_card_cosmetic_defaults
  where user_id=v_seller and card_id=v_card.id and kind='name_outline'),
  'Withdrawing should preserve the seller outline';

 insert into public.bf_trade_listings(seller_id,title,buyer_id)
 values(v_seller,'Card cosmetic transfer test',v_buyer)
 returning id into v_listing;
 select coalesce(sum(copies),0) into v_before_buyer_copies
 from public.cards
 where owner_id=v_buyer and source_catalog_id=v_card.source_catalog_id
  and is_golden=v_card.is_golden and is_monochrome=v_card.is_monochrome;
 perform public.bf_trade_hold_bundle(
  v_seller,
  jsonb_build_object('cards',jsonb_build_array(jsonb_build_object('id',v_card.id,'quantity',1))),
  v_listing,null,false
 );
 perform public.bf_trade_settle(v_listing,null,true,null);
 select id into v_target_card
 from public.cards
 where owner_id=v_buyer and source_catalog_id=v_card.source_catalog_id
  and is_golden=v_card.is_golden and is_monochrome=v_card.is_monochrome
 order by id limit 1;
 assert v_target_card is not null, 'Recipient should receive the card';
 assert (select coalesce(sum(copies),0)=v_before_buyer_copies+1
  from public.cards
  where owner_id=v_buyer and source_catalog_id=v_card.source_catalog_id
   and is_golden=v_card.is_golden and is_monochrome=v_card.is_monochrome),
  'Recipient should receive exactly one card copy';
 assert (select user_id=v_buyer and card_id=v_target_card
  from public.bf_cosmetic_items where id=v_item),
  'The equipped inventory cosmetic should transfer and remain equipped';
 assert public.bf_card_cosmetics(v_target_card)->>'border'=v_cosmetic_key,
  'Recipient card should render the transferred border';
 assert (select key='outline-white' from public.bf_card_cosmetic_defaults
  where user_id=v_buyer and card_id=v_target_card and kind='name_outline'),
  'Recipient card should preserve the transferred free outline';
 assert not exists(select 1 from public.bf_card_cosmetic_defaults
  where user_id=v_seller and card_id=v_card.id and kind='name_outline'),
  'Seller should no longer retain the transferred card outline';

 perform set_config('request.jwt.claim.sub',v_buyer::text,true);
 perform public.bf_cosmetic_move(v_item,null);
 assert (select card_id is null from public.bf_cosmetic_items where id=v_item),
  'Transferred cosmetics should be editable again after the trade closes';
 raise notice 'PASS: card cosmetics preview, escrow lock, return, and recipient transfer';
end
$test$;

rollback;
