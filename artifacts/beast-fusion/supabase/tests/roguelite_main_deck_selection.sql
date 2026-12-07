\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_response jsonb;
  v_prepared jsonb;
  v_run uuid;
  v_card_ids uuid[];
  v_main_copy_ids uuid[];
  v_battle_copy_ids uuid[];
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-main-deck-'||v_user||'@test.invalid','{"username":"RogueMainDeckQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,10000)
    on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  select array_agg((draft.card->>'id')::uuid order by draft.ordinal)
    into v_card_ids
    from jsonb_array_elements(v_start->'draft_pack') with ordinality draft(card,ordinal);
  if cardinality(v_card_ids)<>16 then
    raise exception 'Starting Rogue Run deck must contain sixteen cards.';
  end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-1','card_ids',to_jsonb(v_card_ids)));
  select array_agg(value::uuid order by ordinal desc)
    into v_main_copy_ids
    from jsonb_array_elements_text(v_response->'run'->'saved_decks'->0->'copy_ids')
      with ordinality copies(value,ordinal);

  perform public.bf_roguelite_action(gen_random_uuid(),'create_deck',
    jsonb_build_object('name','Alternate'));
  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-2','copy_ids',to_jsonb(v_main_copy_ids)));
  v_response:=public.bf_roguelite_action(gen_random_uuid(),'set_main_deck',
    jsonb_build_object('deck_id','deck-2'));

  if v_response->'run'->>'main_deck_id'<>'deck-2'
    or v_response->'run'->'deck'->0->>'id'<>v_main_copy_ids[1]::text then
    raise exception 'Selecting another saved deck must immediately make it the active battle deck.';
  end if;

  v_response:=public.bf_roguelite_run_json(v_run);
  if v_response->>'main_deck_id'<>'deck-2'
    or v_response->'deck'->0->>'id'<>v_main_copy_ids[1]::text then
    raise exception 'The selected Main deck must survive a run reload.';
  end if;

  v_prepared:=public.bf_roguelite_prepare_battle(gen_random_uuid());
  select array_agg((card->>'id')::uuid order by ordinal)
    into v_battle_copy_ids
    from jsonb_array_elements(v_prepared->'run'->'deck') with ordinality cards(card,ordinal);
  if v_prepared->'run'->>'main_deck_id'<>'deck-2'
    or v_battle_copy_ids is distinct from v_main_copy_ids
    or v_prepared->'battle'->>'match_id' is null then
    raise exception 'The next Rogue Run battle must use the selected saved Main deck.';
  end if;
end
$test$;

rollback;
