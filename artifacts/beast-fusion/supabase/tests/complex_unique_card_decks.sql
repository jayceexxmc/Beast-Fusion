begin;
do $test$
declare
  test_user uuid := gen_random_uuid();
  card_ids uuid[] := '{}'::uuid[];
  duplicate_ids uuid[];
  saved_deck jsonb;
  legacy_deck_id uuid;
  inserted_card_id uuid;
  rarity_value text;
  denied boolean := false;
  i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(test_user,'complex-unique-'||test_user||'@test.invalid','{"username":"ComplexUniqueQA"}');
  perform set_config('request.jwt.claim.sub',test_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();

  for i in 1..16 loop
    rarity_value := case
      when i <= 3 then 'common'
      when i <= 6 then 'uncommon'
      when i <= 9 then 'rare'
      when i <= 12 then 'epic'
      when i <= 14 then 'legendary'
      else 'mythical'
    end;
    insert into public.cards(
      owner_id,name,element,power,category,rarity,copies,
      complex_ability_id,discovery_identity,image_path
    )
    values(
      test_user,'Unique deck fixture '||i,'Water',4,'Animal',rarity_value,2,
      'herd','complex-unique:'||gen_random_uuid()::text,'fixture.png'
    )
    returning id into inserted_card_id;
    card_ids := array_append(card_ids,inserted_card_id);
  end loop;

  saved_deck := public.bf_complex_deck_save(null,'Unique card deck',card_ids);
  assert jsonb_array_length(public.bf_complex_match_deck_cards(
    test_user,(saved_deck->>'id')::uuid
  )) = 16,'A legal deck of unique cards should save and load.';

  duplicate_ids := card_ids;
  duplicate_ids[16] := card_ids[1];
  begin
    perform public.bf_complex_deck_save(null,'Duplicate card deck',duplicate_ids);
    raise exception 'A deck with a duplicate card ID was saved';
  exception when raise_exception then
    if sqlerrm like '%cannot contain duplicate cards%' then denied := true; else raise; end if;
  end;
  assert denied,'Saving must reject duplicate IDs even when the player owns extra copies.';

  insert into public.bf_complex_decks(owner_id,name,card_ids)
  values(test_user,'Legacy duplicate deck',duplicate_ids)
  returning id into legacy_deck_id;
  denied := false;
  begin
    perform public.bf_complex_match_deck_cards(test_user,legacy_deck_id);
    raise exception 'A legacy deck with duplicate IDs was loaded into a match';
  exception when raise_exception then
    if sqlerrm like '%contains duplicate cards%' then denied := true; else raise; end if;
  end;
  assert denied,'Match loading must reject legacy decks with duplicate IDs.';
end
$test$;
rollback;
