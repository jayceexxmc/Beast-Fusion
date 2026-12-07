\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_start jsonb;
  v_response jsonb;
  v_run uuid;
  v_deck uuid[];
  v_saved_decks jsonb;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-deck-names-'||v_user||'@test.invalid','{"username":"RogueDeckNameQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,10000)
    on conflict(user_id) do update set balance=10000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  select array_agg((draft.card->>'id')::uuid order by draft.ordinal)
    into v_deck
  from jsonb_array_elements(v_start->'draft_pack') with ordinality draft(card,ordinal);
  if cardinality(v_deck)<>16 then
    raise exception 'Starting Roguelite deck must contain sixteen cards.';
  end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'edit_deck',
    jsonb_build_object('deck_id','deck-1','card_ids',to_jsonb(v_deck)));
  v_response:=public.bf_roguelite_action(gen_random_uuid(),'create_deck',
    jsonb_build_object('name','Boss counter'));
  if v_response->'run'->'saved_decks'->1->>'name'<>'Boss counter' then
    raise exception 'A new saved deck must retain the name supplied by the player.';
  end if;

  v_response:=public.bf_roguelite_action(gen_random_uuid(),'rename_deck',
    jsonb_build_object('deck_id','deck-2','name','Stormbreakers'));
  if v_response->'run'->'saved_decks'->1->>'name'<>'Stormbreakers' then
    raise exception 'Renaming a saved deck must persist the new name.';
  end if;

  v_saved_decks:=public.bf_roguelite_run_json(v_run)->'saved_decks';
  if v_saved_decks->1->>'name'<>'Stormbreakers' then
    raise exception 'A renamed deck name must remain saved after reloading the run.';
  end if;

  begin
    perform public.bf_roguelite_action(gen_random_uuid(),'rename_deck',
      jsonb_build_object('deck_id','deck-2','name','   '));
    raise exception 'Blank deck names should be rejected.';
  exception when others then
    if sqlerrm='Blank deck names should be rejected.' then raise; end if;
  end;
end
$test$;

rollback;
