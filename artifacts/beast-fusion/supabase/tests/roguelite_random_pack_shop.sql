\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid;
  v_ability text;
  v_identity text;
  v_art_path text;
  v_start jsonb;
  v_shop jsonb;
  v_offers jsonb;
  v_result jsonb;
  v_replay jsonb;
  v_pack_card jsonb;
  v_card_id uuid;
  v_request uuid:=gen_random_uuid();
  v_attempt integer;
  v_pack_count integer;
  v_distinct_pack_count integer;
  v_fusion_seen boolean:=false;
  v_discount_packs_seen text[]:=array[]::text[];
  v_offer jsonb;
  v_expected_cost integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;
  if not exists(
    select 1 from public.bf_complex_roguelite_relics
    where id='guardian_angel'
      and description='The first time an allied card would be destroyed each battle, prevent its destruction.'
  ) then
    raise exception 'Guardian Angel should prevent destruction without changing the saved Power.';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-random-packs-'||v_user||'@test.invalid','{"username":"RoguePackQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance)
  values(v_user,5000)
  on conflict(user_id) do update set balance=5000;

  select id into v_ability
  from public.bf_complex_ability_catalog
  where not fakimal_only
  order by id
  limit 1;
  if v_ability is null then raise exception 'Complex Mode ability fixtures are missing'; end if;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  if v_run is null then raise exception 'The Roguelite test run did not start'; end if;

  for v_attempt in 1..64 loop
    v_shop:=public.bf_roguelite_refresh_shop(v_run);
    select count(*),count(distinct offer->>'id')
    into v_pack_count,v_distinct_pack_count
    from jsonb_array_elements(v_shop) as offers(offer)
    where offer->>'kind'='pack';
    if v_pack_count<>3 or v_distinct_pack_count<>3 then
      raise exception 'A shop refresh returned % packs but % distinct pack types: %',
        v_pack_count,v_distinct_pack_count,v_shop;
    end if;
    if exists(
      select 1
      from jsonb_array_elements(v_shop) as offers(offer)
      where offer->>'kind'='pack'
        and offer->>'id' not in ('air_pack','earth_pack','water_pack','wild_pack','mythic_pack','fusion_pack')
    ) then
      raise exception 'A Roguelite shop refresh returned an unknown pack type: %',v_shop;
    end if;
    if not exists(
      select 1 from jsonb_array_elements(v_shop) as offers(offer)
      where offer->>'id'='draft_pack_16' and (offer->>'cost')::integer=1000
    ) then
      raise exception 'The coin Draft Pack should remain in the shop for 1,000 coins.';
    end if;
    if exists(
      select 1 from jsonb_array_elements(v_shop) as offers(offer)
      where offer->>'kind'='pack' and
        (offer->>'cost')::integer<>case offer->>'id'
          when 'air_pack' then 20 when 'earth_pack' then 20 when 'water_pack' then 20
          when 'wild_pack' then 20 when 'mythic_pack' then 80 when 'fusion_pack' then 125
        end
    ) then
      raise exception 'A pack price changed unexpectedly: %',v_shop;
    end if;
    if exists(
      select 1 from jsonb_array_elements(v_shop) as offers(offer)
      where offer->>'id'='fusion_pack'
    ) then
      v_fusion_seen:=true;
      exit;
    end if;
  end loop;
  if not v_fusion_seen then
    raise exception 'The random pack pool did not offer Fusion Pack in 64 refreshes.';
  end if;

  update public.bf_complex_roguelite_runs
  set relics=jsonb_build_array(jsonb_build_object(
    'id','bargain_hunter','name','Bargain Hunter','description','All packs cost 5 less RP.'
  ))
  where id=v_run;
  for v_attempt in 1..256 loop
    v_shop:=public.bf_roguelite_refresh_shop(v_run);
    for v_offer in select value from jsonb_array_elements(v_shop) as offers(value)
      where value->>'kind'='pack'
    loop
      v_expected_cost:=case v_offer->>'id'
        when 'air_pack' then 15 when 'earth_pack' then 15 when 'water_pack' then 15
        when 'wild_pack' then 15 when 'mythic_pack' then 75 when 'fusion_pack' then 120
        else null end;
      if (v_offer->>'cost')::integer is distinct from v_expected_cost
        or (v_offer->>'base_cost')::integer is distinct from v_expected_cost
        or coalesce((v_offer->>'ticket_discount')::boolean,true) then
        raise exception 'Bargain Hunter did not discount all packs consistently: %',v_offer;
      end if;
      if not ((v_offer->>'id')=any(v_discount_packs_seen)) then
        v_discount_packs_seen:=array_append(v_discount_packs_seen,v_offer->>'id');
      end if;
    end loop;
    exit when cardinality(v_discount_packs_seen)=6;
  end loop;
  if cardinality(v_discount_packs_seen)<>6 then
    raise exception 'The discounted shop did not expose all six pack types: %',v_discount_packs_seen;
  end if;

  v_identity:='fusion:roguelite-pack-'||v_user::text;
  v_art_path:='test/roguelite-fusion-pack-'||v_user::text||'.webp';
  insert into public.bf_discoveries(
    kind,identity,name,element,secondary_element,tertiary_element,power,rarity,
    species,art_seed,recipe,founder_id,founder_username,discovered_at
  ) values(
    'fusion',v_identity,'Roguelite Fusion Pack QA','Water','Earth',null,4,'common',
    'test fusion',650001,'{"ingredients":[]}'::jsonb,v_user,'RoguePackQA',clock_timestamp()
  );
  insert into public.bf_shared_defaults(identity,name,image_path,element,power,rarity,retired,exclusive)
  values(v_identity,'Roguelite Fusion Pack QA',v_art_path,'Water',4,'common',false,false);
  insert into storage.objects(id,bucket_id,name,metadata,owner_id)
  values(gen_random_uuid(),'catalog-art',v_art_path,'{}'::jsonb,null);
  insert into public.bf_complex_fusion_ability_assignments(identity,ability_id)
  values(v_identity,v_ability);

  select coalesce(jsonb_agg(offer order by ordinality),'[]'::jsonb)
  into v_offers
  from jsonb_array_elements(v_shop) with ordinality as offers(offer,ordinality)
  where offer->>'id'<>'fusion_pack';
  v_offers:=v_offers||jsonb_build_array(jsonb_build_object(
    'id','fusion_pack',
    'name','Fusion Pack',
    'description','3 random shared Fusion cards · 5% Mythic, 10% Legendary chance each',
    'cost',62,
    'base_cost',125,
    'ticket_discount',false,
    'event_discount',true,
    'original_cost',125,
    'kind','pack',
    'purchased',false
  ));
  update public.bf_complex_roguelite_runs
  set rogue_points=500,
    shop=v_offers,
    upgrades=coalesce(upgrades,'{}'::jsonb)||'{"discount_ticket":true}'::jsonb
  where id=v_run;

  v_result:=public.bf_roguelite_action(v_request,'buy_shop_item','{"item_id":"fusion_pack"}'::jsonb);
  if (v_result->'run'->>'rogue_points')::integer<>438 then
    raise exception 'Fusion Pack did not apply the half-off ticket price of 62 RP: %',v_result;
  end if;
  if coalesce((v_result->'run'->'upgrades'->>'discount_ticket')::boolean,true) then
    raise exception 'Buying Fusion Pack did not consume the Discount Ticket.';
  end if;
  select card into v_pack_card
  from jsonb_array_elements(v_result->'run'->'obtained_cards') as cards(card)
  where card->>'category'='Fusion' and card->>'name'='Roguelite Fusion Pack QA'
  limit 1;
  if v_pack_card is null then raise exception 'Fusion Pack did not add its Fusion card to the run.'; end if;
  v_card_id:=(v_pack_card->>'id')::uuid;
  if v_pack_card->>'image_path'<>'shared:'||v_art_path
    or v_pack_card->>'complex_ability_id' is distinct from v_ability
    or (v_pack_card->>'run_copies')::integer<>3
    or (select copies from public.cards where id=v_card_id and owner_id=v_user)<>3 then
    raise exception 'Fusion Pack card art, Complex ability, or three-card reward was not preserved: %',v_pack_card;
  end if;
  if not exists(
    select 1 from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
    where offer->>'id'='fusion_pack' and (offer->>'purchased')::boolean
  ) then
    raise exception 'Fusion Pack was not marked as purchased.';
  end if;

  v_replay:=public.bf_roguelite_action(v_request,'buy_shop_item','{"item_id":"fusion_pack"}'::jsonb);
  if v_replay->'run'->'obtained_cards' is distinct from v_result->'run'->'obtained_cards'
    or (select copies from public.cards where id=v_card_id and owner_id=v_user)<>3
    or (select rogue_points from public.bf_complex_roguelite_runs where id=v_run)<>438 then
    raise exception 'Retrying Fusion Pack purchase granted extra cards or charged RP twice.';
  end if;

  raise notice 'PASS: each shop refresh offers three unique random packs, and Fusion Pack grants art-backed shared Fusion cards with Complex abilities and discount support.';
end
$test$;
rollback;
