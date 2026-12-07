\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='72700000-0000-0000-0000-000000000001';
  v_run uuid;
  v_match uuid;
  v_state jsonb;
  v_choice jsonb;
  v_response jsonb;
  v_result jsonb;
  v_battle public.bf_complex_roguelite_battles;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable database only.'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-pack-event@game.test','{"username":"Pack Event Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;

  if public.bf_roguelite_pack_event_chance(1)<>0
    or public.bf_roguelite_pack_event_chance(2)<>0
    or public.bf_roguelite_pack_event_chance(3)<>0.20
    or public.bf_roguelite_pack_event_chance(4)<>0.30
    or public.bf_roguelite_pack_event_chance(5)<>0.40
    or has_function_privilege('authenticated','public.bf_roguelite_pack_event_chance(integer)','execute') then
    raise exception 'Only above-Standard bots should receive the increasing pack-plus-event chance.'; end if;

  if position('roguelite_pack_event_choice_727' in
      pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure))=0
    or position('rogue_pack_event_selection_727' in
      pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure))=0
    or position('roguelite_pack_and_event_settlement_727' in
      pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure))=0 then
    raise exception 'Pack-plus-event generation or settlement is missing.'; end if;

  v_result:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_result#>>'{run,id}')::uuid;
  v_state:=public.bf_roguelite_encounters();
  if v_run is null or jsonb_array_length(v_state->'choices')<>3 then
    raise exception 'Rogue Run encounters did not load.'; end if;

  update public.bf_roguelite_encounter_sets
  set choices=jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(choices,'{0,difficulty}','"Challenging"'::jsonb,true),
        '{0,rp_boost}','15'::jsonb,true),
      '{0,pack_reward}',
      '{"id":"wild_pack","name":"Wild Pack","kind":"pack","visual_id":"wild_pack"}'::jsonb,true),
    '{0,event}',
    '{"id":"rogue_points","title":"RP Cache","description":"Find Rogue Points."}'::jsonb,true)
  where run_id=v_run and level=1;

  select choice into v_choice
  from public.bf_roguelite_encounter_sets s
  cross join lateral jsonb_array_elements(s.choices) choice
  where s.run_id=v_run and s.level=1 and choice->>'id'=(v_state#>>'{choices,0,id}');
  if v_choice->>'difficulty'<>'Challenging'
    or nullif(v_choice->'pack_reward','null'::jsonb) is null
    or nullif(v_choice->'event','null'::jsonb) is null
    or (v_choice->>'rp_boost')::integer<>15 then
    raise exception 'The offer preview must show the pack, event, and RP bonus together.'; end if;

  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6,
      'result',jsonb_build_object('laneTotals','{}'::jsonb)) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  select * into v_battle from public.bf_complex_roguelite_battles where match_id=v_match;
  if v_result#>>'{event,id}' is distinct from 'rogue_points'
    or v_result#>>'{last_result,pack_reward,name}' is distinct from 'Wild Pack'
    or coalesce(jsonb_array_length(v_result#>'{last_result,pack_reward,cards}'),0)<>3
    or (v_result#>>'{last_result,encounter_rp}')::integer<>15
    or v_battle.event_id is distinct from 'rogue_points'
    or v_battle.encounter_reward is null then
    raise exception 'Winning a bundle must settle its advertised pack, event, and RP bonus.'; end if;
end
$test$;
rollback;
