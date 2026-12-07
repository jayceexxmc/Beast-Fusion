\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='72200000-0000-0000-0000-000000000001';
  v_run uuid;
  v_state jsonb;
  v_choice jsonb;
  v_response jsonb;
  v_match uuid;
  v_result jsonb;
  v_pack jsonb;
  v_before integer;
  v_after integer;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable database only.'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'rogue-reward-exclusive@game.test','{"username":"Reward Runner"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;

  if round(public.bf_roguelite_rp_only_chance(1)::numeric,2)<>0.70
    or round(public.bf_roguelite_rp_only_chance(2)::numeric,2)<>0.50
    or round(public.bf_roguelite_rp_only_chance(3)::numeric,2)<>0.25
    or round(public.bf_roguelite_rp_only_chance(4)::numeric,2)<>0.10
    or public.bf_roguelite_rp_only_chance(5)<>0.05
    or has_function_privilege('authenticated','public.bf_roguelite_rp_only_chance(integer)','execute') then
    raise exception 'RP bonus odds must favor easy bots and keep the helper private.'; end if;

  v_result:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_result#>>'{run,id}')::uuid;
  v_state:=public.bf_roguelite_encounters();
  if v_run is null or jsonb_array_length(v_state->'choices')<>3 then
    raise exception 'Rogue Run encounters did not load.'; end if;
  if exists(
    select 1 from jsonb_array_elements(v_state->'choices') choice
    where (nullif(choice->'pack_reward','null'::jsonb) is not null
        and nullif(choice->'event','null'::jsonb) is not null)
      or (not coalesce((choice->>'boss')::boolean,false)
        and nullif(choice->'event','null'::jsonb) is null
        and nullif(choice->'pack_reward','null'::jsonb) is null)
      or (nullif(choice->'event','null'::jsonb) is not null
        and (choice->>'rp_boost')::integer>0)
  ) then raise exception 'Every non-event bot must offer a pack; an RP boost may accompany it.'; end if;

  -- A no-event win grants both the configured RP bonus and a victory pack.
  update public.bf_roguelite_encounter_sets
  set choices=jsonb_set(jsonb_set(jsonb_set(choices,'{0,rp_boost}','10'::jsonb,true),
    '{0,pack_reward}','{"id":"wild_pack","name":"Wild Pack","kind":"pack","visual_id":"wild_pack"}'::jsonb,true),
    '{0,event}','null'::jsonb,true)
  where run_id=v_run and level=1;
  select choice into v_choice from public.bf_roguelite_encounter_sets s
    cross join lateral jsonb_array_elements(s.choices) choice
    where s.run_id=v_run and s.level=1 and choice->>'id'=(v_state#>>'{choices,0,id}');
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6,
      'result',jsonb_build_object('laneTotals','{}'::jsonb)) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  v_pack:=v_result#>'{last_result,pack_reward}';
  if (v_result#>>'{last_result,encounter_rp}')::integer<>10
    or jsonb_array_length(v_pack->'cards')<>3
    or (v_pack->>'name')<>'Wild Pack'
    or (select event from public.bf_complex_roguelite_runs where id=v_run) is not null
    or (select event_rolled_at from public.bf_complex_roguelite_battles where match_id=v_match) is null
    or (select event_id from public.bf_complex_roguelite_battles where match_id=v_match) is not null then
    raise exception 'A no-event victory must deliver the RP bonus and a pack, without rolling another event.'; end if;
  if (select count(*) from public.bf_complex_roguelite_rp_events
      where run_id=v_run and event_key='encounter:'||v_match::text)<>1 then
    raise exception 'The encounter RP bonus must be recorded once.'; end if;

  -- A named event is delivered without an extra opponent-selection RP boost.
  v_state:=public.bf_roguelite_encounters();
  update public.bf_roguelite_encounter_sets
  set choices=jsonb_set(jsonb_set(jsonb_set(choices,'{0,rp_boost}','0'::jsonb,true),
    '{0,pack_reward}','null'::jsonb,true),
    '{0,event}','{"id":"rogue_points","title":"RP Cache","description":"Find Rogue Points."}'::jsonb,true)
  where run_id=v_run and level=2;
  select choice into v_choice from public.bf_roguelite_encounter_sets s
    cross join lateral jsonb_array_elements(s.choices) choice
    where s.run_id=v_run and s.level=2 and choice->>'id'=(v_state#>>'{choices,0,id}');
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  if v_result#>>'{event,id}'<>'rogue_points'
    or (v_result#>>'{last_result,encounter_rp}')::integer<>0
    or exists(select 1 from public.bf_complex_roguelite_rp_events
      where run_id=v_run and event_key='encounter:'||v_match::text) then
    raise exception 'A named event must not include a separate encounter RP bonus.'; end if;

  -- A pack without RP remains a pack-only encounter reward.
  v_state:=public.bf_roguelite_encounters();
  select cardinality(obtained_card_ids) into v_before
    from public.bf_complex_roguelite_runs where id=v_run;
  update public.bf_roguelite_encounter_sets
  set choices=jsonb_set(jsonb_set(jsonb_set(choices,'{0,rp_boost}','0'::jsonb,true),
    '{0,pack_reward}','{"id":"wild_pack","name":"Wild Pack","kind":"pack","visual_id":"wild_pack"}'::jsonb,true),
    '{0,event}','null'::jsonb,true)
  where run_id=v_run and level=3;
  select choice into v_choice from public.bf_roguelite_encounter_sets s
    cross join lateral jsonb_array_elements(s.choices) choice
    where s.run_id=v_run and s.level=3 and choice->>'id'=(v_state#>>'{choices,0,id}');
  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  v_pack:=v_result#>'{last_result,pack_reward}';
  select cardinality(obtained_card_ids) into v_after
    from public.bf_complex_roguelite_runs where id=v_run;
  if jsonb_array_length(v_pack->'cards')<>3
    or (v_result#>>'{last_result,encounter_rp}')::integer<>0
    or v_after-v_before<3 then
    raise exception 'A pack-only encounter must not invent an RP bonus.'; end if;

  -- Bosses retain their guaranteed special pack and never offer encounter RP.
  update public.bf_complex_roguelite_runs set level=10,event=null where id=v_run;
  v_state:=public.bf_roguelite_encounters();
  if jsonb_array_length(v_state->'choices')<>1
    or nullif(v_state#>'{choices,0,pack_reward}','null'::jsonb) is null
    or (v_state#>>'{choices,0,rp_boost}')::integer<>0 then
    raise exception 'Boss choices must keep their pack reward without an encounter RP bonus.'; end if;
end
$test$;
rollback;
