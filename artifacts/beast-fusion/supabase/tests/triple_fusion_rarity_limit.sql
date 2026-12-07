begin;
do $test$
declare
  u uuid := gen_random_uuid();
  triple_ids uuid[] := '{}'::uuid[];
  animal_ids uuid[] := '{}'::uuid[];
  card_id uuid;
  rarity_value text;
  power_value integer;
  deck_row public.decks;
  complex_saved jsonb;
  complex_legal_ids uuid[];
  complex_duplicate_ids uuid[];
  bot_cards jsonb;
  denied boolean := false;
  i integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,'triple-rarity-'||u||'@test.invalid','{"username":"TripleRarityQA"}');
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  perform set_config('bf.rank_reward_grant',u::text,true);

  for i in 1..10 loop
    rarity_value := case
      when i <= 2 then 'common'
      when i <= 4 then 'uncommon'
      when i <= 6 then 'rare'
      when i <= 8 then 'epic'
      when i = 9 then 'legendary'
      else 'mythical'
    end;
    power_value := case i
      when 1 then 7 when 2 then 8 when 3 then 9 when 4 then 10
      when 5 then 4 when 6 then 5 when 7 then 6 when 8 then 7
      when 9 then 8 else 9
    end;
    insert into public.cards(owner_id,name,element,power,category,rarity,copies,complex_ability_id,discovery_identity,image_path)
    values(u,'Animal rarity fixture '||i,'Air',power_value,'Animal',rarity_value,1,'herd','triple-rarity-animal:'||gen_random_uuid()::text,'fixture.png')
    returning id into card_id;
    animal_ids := array_append(animal_ids,card_id);
  end loop;

  for i in 1..7 loop
    rarity_value := case i
      when 1 then 'common'
      when 2 then 'uncommon'
      when 3 then 'rare'
      when 4 then 'epic'
      when 5 then 'legendary'
      when 6 then 'mythical'
      else 'common'
    end;
    insert into public.cards(
      owner_id,name,element,secondary_element,tertiary_element,power,
      category,rarity,copies,complex_ability_id,discovery_identity,recipe,image_path
    )
    values(
      u,'Triple rarity fixture '||i,'Air','Water','Earth',i-1,
      'Fusion',rarity_value,1,'herd','triple-rarity-fusion:'||gen_random_uuid()::text,
      jsonb_build_object('parents',to_jsonb(array[animal_ids[i],animal_ids[i+1],animal_ids[i+2]])),'fixture.png'
    )
    returning id into card_id;
    triple_ids := array_append(triple_ids,card_id);
  end loop;
  perform set_config('bf.rank_reward_grant','',true);

  deck_row := public.save_deck('One triple per tier',triple_ids[1:4]||animal_ids[1:8],null);
  assert jsonb_array_length(public.bf_deck(u,deck_row.id)) = 12;

  denied := false;
  begin
    perform public.save_deck('Duplicate triple tier',array[triple_ids[1],triple_ids[7]]||animal_ids,null);
    raise exception 'A simple deck with two triple cards of one rarity was saved';
  exception when raise_exception then
    if sqlerrm like '%one triple-element card per rarity tier%' then denied := true; else raise; end if;
  end;
  assert denied,'Simple deck save must reject two triple cards in one rarity tier';

  execute 'alter table public.decks disable trigger bf_deck_triple_limit';
  deck_row := public.save_deck('Legacy duplicate triple tier',array[triple_ids[1],triple_ids[7]]||animal_ids,null);
  execute 'alter table public.decks enable trigger bf_deck_triple_limit';
  denied := false;
  begin
    perform public.bf_deck(u,deck_row.id);
    raise exception 'Match validation accepted two triple cards of one rarity';
  exception when raise_exception then
    if sqlerrm like '%Only one triple-element card is allowed in this rarity tier%' then denied := true; else raise; end if;
  end;
  assert denied,'Simple match validation must reject a legacy deck with a duplicate triple rarity';

  complex_legal_ids := triple_ids[1:6]||animal_ids;
  complex_saved := public.bf_complex_deck_save(null,'One triple each rarity',complex_legal_ids);
  assert jsonb_array_length(public.bf_complex_match_deck_cards(u,(complex_saved->>'id')::uuid)) = 16;
  assert public.bf_complex_match_deck_cards(u,(complex_saved->>'id')::uuid)->0->>'category' = 'Fusion';
  update public.bf_catalog_presentation set art_only=false where singleton;
  bot_cards := public.bf_complex_match_bot_cards(u,gen_random_uuid());
  assert jsonb_array_length(bot_cards) = 16;
  assert not exists (
    select 1
    from jsonb_array_elements(bot_cards) selected(card)
    where selected.card->>'category' = 'Fusion'
      and jsonb_array_length(selected.card->'elements') = 3
    group by selected.card->>'rarity'
    having count(*) > 1
  ),'Bot decks must not repeat a triple-element Fusion rarity';

  complex_duplicate_ids := array[
    triple_ids[1],triple_ids[7],animal_ids[1],
    triple_ids[2],animal_ids[3],animal_ids[4],
    triple_ids[3],animal_ids[5],animal_ids[6],
    triple_ids[4],animal_ids[7],animal_ids[8],
    triple_ids[5],animal_ids[9],
    triple_ids[6],animal_ids[10]
  ];
  denied := false;
  begin
    perform public.bf_complex_deck_save(null,'Two common triples',complex_duplicate_ids);
    raise exception 'A Complex Mode deck with two triple Fusions of one rarity was saved';
  exception when raise_exception then
    if sqlerrm like '%Only one triple-element Fusion is allowed per rarity tier%' then denied := true; else raise; end if;
  end;
  assert denied,'Complex Mode deck save must reject two triple Fusions in one rarity tier';

  insert into public.bf_complex_decks(owner_id,name,card_ids)
  values(u,'Legacy duplicate triple tier',complex_duplicate_ids);
  denied := false;
  begin
    perform public.bf_complex_match_deck_cards(u,(
      select id from public.bf_complex_decks where owner_id=u and name='Legacy duplicate triple tier'
    ));
    raise exception 'Match validation accepted a legacy Complex Mode deck with duplicate triple rarity';
  exception when raise_exception then
    if sqlerrm like '%more than one triple-element Fusion in a rarity tier%' then denied := true; else raise; end if;
  end;
  assert denied,'Complex Mode match loading must reject legacy decks with duplicate triple rarity';
end
$test$;
rollback;
