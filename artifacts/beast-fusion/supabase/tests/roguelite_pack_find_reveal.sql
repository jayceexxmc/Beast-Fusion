\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid:=gen_random_uuid();
  v_battle uuid;
  v_event jsonb;
  v_battle_payload jsonb;
  v_run_event jsonb;
  v_pack_cards jsonb;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-pack-find-'||v_user||'@test.invalid','{"username":"PackFindQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.bf_complex_roguelite_runs(
    id,user_id,status,rogue_points,obtained_card_ids
  ) values(v_run,v_user,'active',0,'{}'::uuid[]);

  insert into public.bf_complex_roguelite_battles(
    run_id,level,opponent_name,opponent_deck,status
  ) values(
    v_run,1,'Pack Find QA Bot',
    jsonb_build_object('encounter',jsonb_build_object('event',jsonb_build_object('id','pack'))),
    'complete'
  ) returning id into v_battle;

  v_event:=public.bf_roguelite_roll_event(v_run,v_battle);
  v_pack_cards:=v_event#>'{pack_reward,cards}';
  select event_payload into v_battle_payload
  from public.bf_complex_roguelite_battles where id=v_battle;
  select event into v_run_event
  from public.bf_complex_roguelite_runs where id=v_run;

  if v_event->>'id' is distinct from 'pack'
    or v_event->>'battle_id' is distinct from v_battle::text
    or v_event#>>'{pack_reward,kind}' is distinct from 'pack'
    or v_event#>>'{pack_reward,name}' not in ('Air Pack','Earth Pack','Water Pack')
    or v_event#>>'{pack_reward,visual_id}' not in ('air_pack','earth_pack','water_pack')
    or coalesce(jsonb_array_length(v_pack_cards),0)<>3 then
    raise exception 'Pack Find did not return the exact three-card pack opening receipt: %',v_event;
  end if;

  if v_battle_payload is distinct from v_event or v_run_event is distinct from v_event then
    raise exception 'The pack opening receipt was not saved for event recovery.';
  end if;

  if exists(
    select 1
    from jsonb_array_elements(v_pack_cards) reward
    where nullif(reward->>'id','') is null
      or nullif(reward->>'name','') is null
      or nullif(reward->>'complex_ability_id','') is null
      or not exists(
        select 1 from public.cards owned
        where owned.id=(reward->>'id')::uuid and owned.owner_id=v_user
      )
      or not exists(
        select 1
        from public.bf_complex_roguelite_runs run
        cross join lateral unnest(run.obtained_card_ids) as obtained(card_id)
        where run.id=v_run and obtained.card_id=(reward->>'id')::uuid
      )
  ) then
    raise exception 'A revealed pack card was not already saved to the run and collection.';
  end if;

  raise notice 'PASS: Pack Find stores its exact three-card receipt with the run and collection rewards.';
end
$test$;
rollback;
