begin;

insert into auth.users(id,email,raw_user_meta_data)
values
  ('29300000-0000-0000-0000-000000000001','admin-shop-gift-admin@game.test','{"username":"ShopGiftAdmin"}'),
  ('29300000-0000-0000-0000-000000000002','admin-shop-gift-player@game.test','{"username":"ShopGiftPlayer"}')
on conflict(id) do nothing;
insert into public.bf_admin_users(user_id)
values('29300000-0000-0000-0000-000000000001') on conflict do nothing;

do $$
declare
  admin_id uuid:='29300000-0000-0000-0000-000000000001';
  player_id uuid:='29300000-0000-0000-0000-000000000002';
  message_one uuid;
  message_two uuid;
  claim_one jsonb;
  claim_two jsonb;
  item jsonb;
begin
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  begin
    perform public.bf_inbox_send(jsonb_build_object(
      'request_id','29300000-0000-0000-0000-000000000003',
      'audience','all','title','Invalid broadcast','body','Must reject paid gifts',
      'gifts',jsonb_build_array(jsonb_build_object(
        'kind','shop_item','key','coins-20000','quantity',1
      ))
    ));
    raise exception 'Paid shop gifts unexpectedly allowed an all-player audience';
  exception when others then
    if sqlerrm='Paid shop gifts unexpectedly allowed an all-player audience'
      or sqlerrm not ilike '%only be sent to one player%' then raise; end if;
  end;

  message_one:=(public.bf_inbox_send(jsonb_build_object(
    'request_id','29300000-0000-0000-0000-000000000004',
    'audience','player','target_id',player_id,
    'title','Shop purchase support','body','These shop items were added to your account.',
    'gifts',jsonb_build_array(
      jsonb_build_object('kind','shop_item','key','coins-20000','quantity',2),
      jsonb_build_object('kind','shop_item','key','custom-voucher','quantity',2),
      jsonb_build_object('kind','shop_item','key','fusion-cells-5','quantity',3),
      jsonb_build_object('kind','shop_item','key','fusion-cells-20','quantity',4),
      jsonb_build_object('kind','shop_item','key','fusion-cells-50','quantity',7),
      jsonb_build_object('kind','shop_item','key','coin-shield-1','quantity',2),
      jsonb_build_object('kind','shop_item','key','coin-shield-3','quantity',4),
      jsonb_build_object('kind','shop_item','key','coin-shield-10','quantity',7)
    )
  ))->>'id')::uuid;

  insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
  values
    ('29300000-0000-0000-0000-000000000011','Test Air Mythic','Air',5,'mythical','Test Air Mythic',293),
    ('29300000-0000-0000-0000-000000000012','Test Earth Mythic','Earth',5,'mythical','Test Earth Mythic',294),
    ('29300000-0000-0000-0000-000000000013','Test Water Mythic','Water',5,'mythical','Test Water Mythic',295),
    ('29300000-0000-0000-0000-000000000014','Test Air Mythic Two','Air',6,'mythical','Test Air Mythic Two',296)
  on conflict(id) do nothing;
  insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
  values
    ('29300000-0000-0000-0000-000000000021','Shop Gift Common','Air',1,'common','Shop Gift Common',321),
    ('29300000-0000-0000-0000-000000000022','Shop Gift Rare','Water',3,'rare','Shop Gift Rare',322),
    ('29300000-0000-0000-0000-000000000023','Shop Gift Epic','Earth',4,'epic','Shop Gift Epic',323),
    ('29300000-0000-0000-0000-000000000024','Shop Gift Legendary','Air',5,'legendary','Shop Gift Legendary',324)
  on conflict(id) do nothing;
  for i in 1..12 loop
    insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
    values
      (gen_random_uuid(),'Shop Gift Air Mythic '||i,'Air',5,'mythical','Shop Gift Air Mythic '||i,300+i),
      (gen_random_uuid(),'Shop Gift Earth Mythic '||i,'Earth',5,'mythical','Shop Gift Earth Mythic '||i,400+i),
      (gen_random_uuid(),'Shop Gift Water Mythic '||i,'Water',5,'mythical','Shop Gift Water Mythic '||i,500+i);
  end loop;
  insert into public.bf_shared_defaults(identity,image_path)
  select 'animal:'||id::text,'/fixtures/admin-shop-gift/'||id::text||'.webp'
  from public.bf_animal_catalog
  on conflict(identity) do update set image_path=excluded.image_path;
  assert public.bf_triple_mythic_fusion_available();

  message_two:=(public.bf_inbox_send(jsonb_build_object(
    'request_id','29300000-0000-0000-0000-000000000005',
    'audience','player','target_id',player_id,
    'title','More shop purchase support','body','Claim these special offers in the Inbox.',
    'gifts',jsonb_build_array(
      jsonb_build_object('kind','shop_item','key','supporter-30','quantity',1),
      jsonb_build_object('kind','shop_item','key','mythic-fusion','quantity',1),
      jsonb_build_object('kind','shop_item','key','devotional-pack-30','quantity',1),
      jsonb_build_object('kind','shop_item','key','daily-spin-paid','quantity',5),
      jsonb_build_object('kind','shop_item','key','cloudflare-art-retries','quantity',2)
    )
  ))->>'id')::uuid;

  perform set_config('request.jwt.claim.sub',player_id::text,true);
  claim_one:=public.bf_inbox_claim(message_one);
  assert jsonb_array_length(claim_one->'shop_items')=8;
  assert (select balance=42000 from public.bf_wallets where user_id=player_id);
  assert (select fusion_cells=454 from public.bf_care_wallets where user_id=player_id);
  assert (select balance=93 from public.bf_coin_shields where user_id=player_id);
  assert (select count(*)=2 from public.bf_ranked_custom_requests
    where user_id=player_id and source='paid');
  assert not exists(select 1 from public.bf_store_receipts r
    join public.bf_store_orders o on o.id=r.order_id
    where o.gift_message_id=message_one);
  claim_one:=public.bf_inbox_claim(message_one);
  assert coalesce((claim_one->>'already_applied')::boolean,false);

  claim_two:=public.bf_inbox_claim(message_two);
  assert jsonb_array_length(claim_two->'shop_items')=5;
  assert (select count(*)=1 from public.bf_ai_devotional_packs where user_id=player_id);
  assert (public.bf_ai_devotional_pack_state(player_id)->>'pack_credits')::integer=10;
  assert (select count(*)=1 from jsonb_array_elements(claim_two->'shop_items') item
    where item.value->>'sku'='devotional-pack-30'
      and item.value->'result'->>'devotional_pack_total_credits'='300');
  assert (select count(*)=1 from public.bf_supporter_entitlements
    where user_id=player_id and source='admin');
  assert (select count(*)=1 from public.bf_fusion_art_retry_wallet
    where user_id=player_id and credits=10);
  assert (select paid_spin_count=5 from public.bf_paid_spinner_progress where user_id=player_id);
  assert (select count(*)=5 from public.bf_paid_spinner_receipts where user_id=player_id);
  assert not exists(select 1 from public.bf_store_receipts r
    join public.bf_store_orders o on o.id=r.order_id
    where o.gift_message_id=message_two);
  assert (select count(*)=13 from public.bf_store_orders
    where user_id=player_id and source='admin_gift'
      and gift_message_id in (message_one,message_two));
  assert (select count(*)=0 from jsonb_array_elements(public.bf_store_state()->'orders') x
    where x.value->>'id' in (
      select id::text from public.bf_store_orders where source='admin_gift' and user_id=player_id
    ));

  for item in select value from jsonb_array_elements(claim_two->'shop_items') loop
    assert item ? 'sku' and item ? 'name' and item ? 'result';
  end loop;
  raise notice 'PASS: all 13 paid shop offers are granted only to a targeted player, preserve store fulfillment, and create no Whop receipts.';
end $$;

rollback;
