begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_card_ids uuid[];
  v_duplicate_ids uuid[];
  v_stale_ids uuid[];
  v_duplicate_deck public.decks;
  v_stale_deck public.decks;
  v_saved_deck public.decks;
  v_fusion_id uuid;
  v_denied boolean:=false;
  v_i integer;
  v_power integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,v_user::text||'@arena-unique.test',
    jsonb_build_object('username','ArenaUniqueQA-'||substr(v_user::text,1,8)));
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  perform set_config('bf.rank_reward_grant',v_user::text,true);

  for v_i in 0..11 loop
    v_power:=case when v_i<2 then 0 else v_i-1 end;
    insert into public.cards(owner_id,name,element,power,category,copies)
    values(v_user,'Arena ownership fixture '||v_i,'Air',v_power,'Animal',2);
  end loop;
  perform set_config('bf.rank_reward_grant','',true);
  select array_agg(c.id order by c.power,c.created_at,c.name)
    into v_card_ids
  from public.cards c
  where c.owner_id=v_user and c.name like 'Arena ownership fixture %';
  assert cardinality(v_card_ids)=12,'Fixture must contain twelve distinct owned cards';

  execute 'set local role authenticated';
  v_saved_deck:=public.save_deck('Unique Arena fixture',v_card_ids,null);
  execute 'reset role';
  assert cardinality(v_saved_deck.card_ids)=12,'A valid twelve-card deck should save';
  assert jsonb_array_length(public.bf_deck(v_user,v_saved_deck.id))=12,
    'A unique-card deck should be accepted at match start';

  -- Keep the Power distribution legal while duplicating one card ID.
  v_duplicate_ids:=v_card_ids[1:1]||v_card_ids[3:12]||v_card_ids[1:1];
  v_denied:=false;
  execute 'set local role authenticated';
  begin
    perform public.save_deck('Duplicate Arena fixture',v_duplicate_ids,null);
    raise exception 'A duplicate card ID was accepted on save';
  exception when raise_exception then
    if sqlerrm like '%distinct cards%' then v_denied:=true; else raise; end if;
  end;
  execute 'reset role';
  assert v_denied,'Save must reject duplicate card IDs even when extra copies are owned';

  -- Model legacy rows created before the rule. Do not rewrite or delete them;
  -- both duplicate and stale rows must fail at match start and remain repairable.
  v_stale_ids:=v_card_ids[1:11]||array[gen_random_uuid()];
  execute 'alter table public.decks disable trigger decks_validate_cards';
  insert into public.decks(owner_id,name,card_ids)
  values(v_user,'Legacy duplicate fixture',v_duplicate_ids)
  returning * into v_duplicate_deck;
  insert into public.decks(owner_id,name,card_ids)
  values(v_user,'Legacy stale fixture',v_stale_ids)
  returning * into v_stale_deck;
  execute 'alter table public.decks enable trigger decks_validate_cards';

  assert v_duplicate_deck.card_ids=v_duplicate_ids,'Migration must not rewrite legacy duplicate decks';
  v_denied:=false;
  execute 'set local role authenticated';
  begin
    perform public.start_match('1v1','normal',v_duplicate_deck.id);
    raise exception 'A duplicate-card deck was accepted at match start';
  exception when raise_exception then
    if sqlerrm like '%distinct cards%' then v_denied:=true; else raise; end if;
  end;
  begin
    perform public.start_match('1v1','normal',v_stale_deck.id);
    raise exception 'A stale-card deck was accepted at match start';
  exception when raise_exception then
    if sqlerrm like '%no longer owned%' or sqlerrm like '%unowned cards%' then v_denied:=true; else raise; end if;
  end;
  execute 'reset role';
  assert v_denied,'Match start must reject a legacy duplicate-card deck and a stale-card deck';

  execute 'set local role authenticated';
  v_saved_deck:=public.save_deck('Repaired duplicate fixture',v_card_ids,v_duplicate_deck.id);
  v_saved_deck:=public.save_deck('Repaired stale fixture',v_card_ids,v_stale_deck.id);
  execute 'reset role';
  assert v_saved_deck.card_ids=v_card_ids,'A player can replace stale slots and save a repaired deck';
  assert v_saved_deck.card_ids=v_card_ids,'A player can replace a stale slot and save the repaired deck';

  -- Fusion still spends a spare copy and protects each ingredient's last copy.
  insert into public.bf_care_wallets(user_id,fusion_cells)
  values(v_user,2)
  on conflict(user_id) do update set fusion_cells=greatest(public.bf_care_wallets.fusion_cells,2);
  insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed)
  values(v_user,'Arena spare-copy fusion','Air',4,'Fusion',
    jsonb_build_object('parents',jsonb_build_array(v_card_ids[1],v_card_ids[3])),true)
  returning id into v_fusion_id;
  assert (select c.copies=1 from public.cards c where c.id=v_card_ids[1] and c.owner_id=v_user),
    'Fusion must leave the original ingredient copy';
  assert (select c.copies=1 from public.cards c where c.id=v_card_ids[3] and c.owner_id=v_user),
    'Fusion must leave the original copy of each ingredient';
  assert jsonb_array_length(public.bf_deck(v_user,v_saved_deck.id))=12,
    'Consuming spare Fusion ingredients must not invalidate the saved Arena deck';

  v_denied:=false;
  begin
    insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed)
    values(v_user,'Arena blocked fusion','Air',5,'Fusion',
      jsonb_build_object('parents',jsonb_build_array(v_card_ids[1],v_card_ids[5])),true);
    raise exception 'Fusion consumed an ingredient without a spare copy';
  exception when raise_exception then
    if sqlerrm like '%spare copy%' or sqlerrm like '%two ungraded copies%' then v_denied:=true; else raise; end if;
  end;
  assert v_denied,'Fusion must continue to require a spare copy';
  assert (select c.copies=1 from public.cards c where c.id=v_card_ids[1] and c.owner_id=v_user),
    'A failed Fusion must not consume the retained original copy';

  raise notice 'PASS: unique Arena slots, legacy deck repair, match-start guard, Fusion spare-copy protection';
end
$test$;
rollback;
