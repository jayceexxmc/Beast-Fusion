begin;

do $test$
declare
  admin_id uuid := gen_random_uuid();
  player_id uuid := gen_random_uuid();
  animal_id uuid;
  test_variant_id uuid;
  test_trophy_id uuid;
  message_id uuid;
  receipt jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values
    (admin_id,admin_id||'@admin-gifts.game.test',jsonb_build_object('username','AdminGift'||left(admin_id::text,8))),
    (player_id,player_id||'@admin-gifts.game.test',jsonb_build_object('username','GiftPlayer'||left(player_id::text,8)));
  insert into public.bf_admin_users(user_id) values(admin_id);
  insert into public.bf_animal_catalog(name,species,element,power,rarity,art_seed)
    values('Admin Gift QA Animal','Admin Gift QA Animal','Earth',0,'common',8211)
    returning id into animal_id;
  insert into public.bf_card_variants(parent_identity,label,created_by,create_request)
    values('animal:'||animal_id,'Admin Gift QA Variant',admin_id,gen_random_uuid())
    returning id into test_variant_id;
  insert into public.bf_trophy_catalog(name,image_path)
    values('Admin Gift QA Trophy '||left(gen_random_uuid()::text,8),'catalog/admin-gift-qa.png')
    returning id into test_trophy_id;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  message_id := (public.bf_inbox_send(jsonb_build_object(
    'request_id',gen_random_uuid(),
    'audience','player',
    'target_id',player_id,
    'title','Special collection gifts',
    'body','A gift from the admin team.',
    'gifts',jsonb_build_array(
      jsonb_build_object('kind','card','quantity',1,'key',animal_id,'finish','golden'),
      jsonb_build_object('kind','card','quantity',1,'key',animal_id,'finish','monochrome'),
      jsonb_build_object('kind','variant','quantity',2,'key',test_variant_id),
      jsonb_build_object('kind','trophy','quantity',2,'key',test_trophy_id,'form','invaluable'),
      jsonb_build_object('kind','trophy','quantity',3,'key',test_trophy_id,'form','monochrome')
    )
  ))->>'id')::uuid;

  perform set_config('request.jwt.claim.sub',player_id::text,true);
  receipt := public.bf_inbox_claim(message_id);

  assert exists(
    select 1 from public.cards
    where owner_id=player_id and source_catalog_id=animal_id
      and is_golden and not is_monochrome and copies=1
  );
  assert exists(
    select 1 from public.cards
    where owner_id=player_id and source_catalog_id=animal_id
      and is_monochrome and not is_golden and copies=1
  );
  assert (
    select quantity=5 and invaluable_quantity=2 and monochrome_quantity=3
    from public.bf_player_trophies
    where user_id=player_id and trophy_id=test_trophy_id
  );
  assert (
    select copies=2
    from public.bf_variant_ownership
    where user_id=player_id and variant_id=test_variant_id
  );
  assert exists(
    select 1 from public.cards where owner_id=player_id and standalone_variant_id=test_variant_id
  );
  assert exists(
    select 1 from jsonb_array_elements(receipt->'gifts') gift
    where gift->>'kind'='card' and gift->>'finish'='golden'
  );
  assert exists(
    select 1 from jsonb_array_elements(receipt->'gifts') gift
    where gift->>'kind'='trophy' and gift->>'form'='invaluable'
  );
  assert exists(
    select 1 from jsonb_array_elements(receipt->'gifts') gift
    where gift->>'kind'='variant' and gift->>'quantity'='2'
  );
  raise notice 'PASS: admin Inbox gifts preserve Golden/Monochrome cards, Invaluable/Monochrome trophies, and variant copies.';
end
$test$;

rollback;
