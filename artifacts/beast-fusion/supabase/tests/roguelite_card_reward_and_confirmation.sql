\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='72800000-0000-0000-0000-000000000001';
  v_run uuid;
  v_match uuid;
  v_state jsonb;
  v_choice jsonb;
  v_card jsonb;
  v_catalog_id uuid;
  v_owned_card_id uuid;
  v_response jsonb;
  v_result jsonb;
  v_battle public.bf_complex_roguelite_battles;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable database only.'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-card-reward@game.test','{"username":"Card Reward Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;

  if public.bf_roguelite_pack_card_reward_chance()<>0.25
    or has_function_privilege('authenticated','public.bf_roguelite_pack_card_reward_chance()','execute') then
    raise exception 'Pack offers should have a private 25%% unowned-card replacement chance.'; end if;
  if position('roguelite_card_reward_choice_728' in
      pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure))=0
    or position('roguelite_card_reward_settlement_728' in
      pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure))=0
    or position('roguelite_card_event_preview_728' in
      pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure))=0
    or position('roguelite_unowned_event_card_728' in
      pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure))=0 then
    raise exception 'Card reward offer generation or settlement is missing.'; end if;

  v_result:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_result#>>'{run,id}')::uuid;
  select jsonb_build_object(
    'id',a.id::text,
    'name',a.name,
    'rarity',a.rarity,
    'power',a.power,
    'elements',jsonb_build_array(a.element),
    'complex_ability_id',catalog.complex_ability_id,
    'image_path','shared:'||sd.image_path,
    'category','Animal'
  ),a.id
  into v_card,v_catalog_id
  from public.bf_active_animal_catalog a
  join public.bf_animal_catalog catalog on catalog.id=a.id
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
  join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
  where catalog.complex_ability_id is not null
    and not coalesce(sd.exclusive,false)
    and not exists(select 1 from public.cards owned
      where owned.owner_id=v_user and owned.source_catalog_id=a.id)
  order by random()
  limit 1;
  if v_run is null or v_catalog_id is null then
    raise exception 'The test needs an unowned illustrated public card.'; end if;

  v_state:=public.bf_roguelite_encounters();
  update public.bf_roguelite_encounter_sets
  set choices=jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          jsonb_set(choices,'{0,difficulty}','"Challenging"'::jsonb,true),
          '{0,rp_boost}','15'::jsonb,true),
        '{0,pack_reward}','null'::jsonb,true),
      '{0,card_reward}',v_card,true),
    '{0,event}',
    '{"id":"rogue_points","title":"RP Cache","description":"Find Rogue Points."}'::jsonb,true)
  where run_id=v_run and level=1;

  select choice into v_choice
  from public.bf_roguelite_encounter_sets s
  cross join lateral jsonb_array_elements(s.choices) choice
  where s.run_id=v_run and s.level=1 and choice->>'id'=(v_state#>>'{choices,0,id}');
  if nullif(v_choice->'pack_reward','null'::jsonb) is not null
    or v_choice#>>'{card_reward,id}' is distinct from v_catalog_id::text
    or nullif(v_choice->'event','null'::jsonb) is null then
    raise exception 'The chosen opponent must show the specific card instead of a pack.'; end if;

  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6,
      'result',jsonb_build_object('laneTotals','{}'::jsonb)) where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  select * into v_battle from public.bf_complex_roguelite_battles where match_id=v_match;
  select c.id into v_owned_card_id
  from public.cards c where c.owner_id=v_user and c.source_catalog_id=v_catalog_id;

  if v_result#>>'{event,id}' is distinct from 'rogue_points'
    or v_result#>>'{last_result,encounter_rp}' is distinct from '15'
    or v_owned_card_id is null
    or not exists(
      select 1 from jsonb_array_elements(v_result#>'{last_result,card_rewards}') reward
      where reward->>'name'=v_card->>'name'
        and reward->>'image_path'='shared:'||(
          select image_path from public.bf_shared_defaults where identity='animal:'||v_catalog_id::text
        )
    )
    or v_battle.encounter_reward is not null then
    raise exception 'Winning should add the exact advertised card and event, without granting a pack.'; end if;
end
$test$;
rollback;
