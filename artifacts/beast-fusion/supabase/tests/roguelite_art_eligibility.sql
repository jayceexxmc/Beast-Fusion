\set ON_ERROR_STOP on
begin;

insert into auth.users(id,email,raw_user_meta_data)
values('62800000-0000-0000-0000-000000000001','roguelite-art@game.test','{"username":"RogueArt"}')
on conflict(id) do nothing;
insert into public.bf_wallets(user_id,balance)
values('62800000-0000-0000-0000-000000000001',5000)
on conflict(user_id) do update set balance=5000;

do $test$
declare
  v_user uuid:='62800000-0000-0000-0000-000000000001';
  v_ability text;
  v_art_id uuid;
  v_missing_art_id uuid;
  v_art_path text;
  v_card_id uuid;
  v_start jsonb;
  v_count integer;
  v_function text;
  v_index integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  select id into v_ability from public.bf_complex_ability_catalog order by id limit 1;
  if v_ability is null then raise exception 'Complex Mode ability fixtures are missing'; end if;

  insert into public.bf_shared_defaults(identity,retired,exclusive)
  select 'animal:'||a.id::text,true,false from public.bf_animal_catalog a
  on conflict(identity) do update set retired=true,exclusive=false;

  for v_index in 1..16 loop
    insert into public.bf_animal_catalog(
      name,element,power,rarity,species,art_seed,complex_ability_id
    ) values(
      'Roguelite art fixture '||v_index||' '||left(gen_random_uuid()::text,8),
      'Air',3,'common','test animal',628000+v_index,v_ability
    ) returning id into v_art_id;
    v_art_path:='test/roguelite-art-'||v_art_id::text||'.webp';
    insert into public.bf_shared_defaults(identity,image_path,retired,exclusive)
      values('animal:'||v_art_id::text,v_art_path,false,false)
      on conflict(identity) do update set image_path=excluded.image_path,retired=false,exclusive=false;
    insert into storage.objects(id,bucket_id,name,metadata,owner_id)
      values(gen_random_uuid(),'catalog-art',v_art_path,'{}'::jsonb,null);

    insert into public.bf_animal_catalog(
      name,element,power,rarity,species,art_seed,complex_ability_id
    ) values(
      'Roguelite artless fixture '||v_index||' '||left(gen_random_uuid()::text,8),
      'Earth',4,'common','test animal',628100+v_index,v_ability
    ) returning id into v_missing_art_id;
  end loop;

  if not public.bf_roguelite_card_has_art(v_art_id)
    or public.bf_roguelite_card_has_art(v_missing_art_id) then
    raise exception 'Roguelite art eligibility did not distinguish published and missing artwork';
  end if;

  select image_path into v_art_path from public.bf_shared_defaults
    where identity='animal:'||v_art_id::text;
  insert into public.cards(
    owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description,image_path
  ) values(
    v_user,'Legacy Roguelite art fixture','Air',3,'Animal','common',v_art_id,'test animal',628016,'',''
  ) returning id into v_card_id;
  if public.bf_roguelite_grant_card(v_user,v_art_id) is distinct from v_card_id
    or (select shared_image_path from public.cards where id=v_card_id) is distinct from v_art_path then
    raise exception 'Granting an eligible card did not refresh its shared artwork path';
  end if;

  perform set_config('request.jwt.claim.sub',v_user::text,true);
  v_start:=public.bf_roguelite_start(gen_random_uuid());
  if jsonb_array_length(v_start->'draft_pack')<>16 then
    raise exception 'Roguelite draft did not return 16 cards';
  end if;
  if exists(
    select 1 from jsonb_array_elements(v_start->'draft_pack') item
    where coalesce(item->>'image_path','') not like 'shared:%'
  ) then
    raise exception 'Roguelite draft returned a card without a published shared image';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(v_start->'draft_pack') item
    join public.cards c on c.id=(item->>'id')::uuid
    where not public.bf_roguelite_card_has_art(c.source_catalog_id)
  ) then
    raise exception 'Roguelite draft selected a catalog card without usable artwork';
  end if;

  begin
    perform public.bf_roguelite_grant_card(v_user,v_missing_art_id);
    raise exception 'A card with no published artwork was granted';
  exception when others then
    if sqlerrm='A card with no published artwork was granted' then raise; end if;
    if sqlerrm not ilike '%published artwork%' then raise; end if;
  end;

  v_function:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_count:=(length(v_function)-length(replace(v_function,'join storage.objects roguelite_art','')))/length('join storage.objects roguelite_art');
  if v_count<>4 then raise exception 'Roguelite shop, deck, and optional-boss picks are not all artwork-filtered'; end if;

  v_function:=pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure);
  v_count:=(length(v_function)-length(replace(v_function,'join storage.objects roguelite_art','')))/length('join storage.objects roguelite_art');
  if v_count<>4 then raise exception 'Roguelite random event rewards are not all artwork-filtered'; end if;

  v_function:=pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure);
  v_count:=(length(v_function)-length(replace(v_function,'join storage.objects roguelite_art','')))/length('join storage.objects roguelite_art');
  if v_count<>4 then raise exception 'Roguelite bot and boss deck picks or existing-card art refresh are missing'; end if;

  raise notice 'PASS: drafts, granted cards, shop/event rewards, and bot/boss decks require catalog artwork, and card responses preserve their storage source.';
end
$test$;

rollback;
