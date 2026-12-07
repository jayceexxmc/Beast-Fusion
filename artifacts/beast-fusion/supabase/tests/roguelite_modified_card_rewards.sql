\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='73100000-0000-0000-0000-000000000001';
  v_run uuid;
  v_match uuid;
  v_state jsonb;
  v_choice jsonb;
  v_card jsonb;
  v_modified jsonb;
  v_catalog_id uuid;
  v_catalog_power integer;
  v_power_limit integer;
  v_fixed_power integer;
  v_owned_card_id uuid;
  v_copy_id uuid;
  v_modifier jsonb;
  v_run_card jsonb;
  v_result jsonb;
  v_response jsonb;
  v_battle public.bf_complex_roguelite_battles;
  v_rarity text;
  v_modified_count integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;

  if public.bf_roguelite_modified_card_reward_chance()<>0.05
    or public.bf_roguelite_modified_card_power_limit('common')<>12
    or public.bf_roguelite_modified_card_power_limit('uncommon')<>12
    or public.bf_roguelite_modified_card_power_limit('rare')<>24
    or public.bf_roguelite_modified_card_power_limit('epic')<>24
    or public.bf_roguelite_modified_card_power_limit('legendary')<>30
    or public.bf_roguelite_modified_card_power_limit('mythical')<>30
    or public.bf_roguelite_modified_card_power_limit('one_of_one')<>30 then
    raise exception 'Modified-card chances or rarity Power limits are incorrect.';
  end if;
  if has_function_privilege('authenticated','public.bf_roguelite_maybe_modify_card_reward(jsonb)','execute')
    or position('roguelite_modified_card_rewards_731' in
      pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure))=0
    or position('roguelite_modified_card_settlement_731' in
      pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure))=0 then
    raise exception 'Modified-card reward helpers must remain private and wired into offers and settlement.';
  end if;

  foreach v_rarity in array array['common','uncommon','rare','epic','legendary','mythical'] loop
    v_modified_count:=0;
    v_power_limit:=public.bf_roguelite_modified_card_power_limit(v_rarity);
    for sample_number in 1..1000 loop
      v_modified:=public.bf_roguelite_maybe_modify_card_reward(
        jsonb_build_object('rarity',v_rarity)
      );
      if v_modified ? 'fixed_power' then
        v_modified_count:=v_modified_count+1;
        v_fixed_power:=(v_modified->>'fixed_power')::integer;
        if v_fixed_power<1 or v_fixed_power>v_power_limit then
          raise exception 'A % modified reward had out-of-range fixed Power %.',v_rarity,v_fixed_power;
        end if;
      end if;
    end loop;
    if v_modified_count=0 or v_modified_count>=1000 then
      raise exception 'The modified-card chance did not produce a rare mix for %.',v_rarity;
    end if;
  end loop;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-modified-card@game.test','{"username":"Modified Card Test"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(v_user,100000)
    on conflict(user_id) do update set balance=100000;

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
  ),a.id,a.power,public.bf_roguelite_modified_card_power_limit(a.rarity::text)
  into v_card,v_catalog_id,v_catalog_power,v_power_limit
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
    raise exception 'The test needs an unowned illustrated public card.';
  end if;

  v_fixed_power:=v_power_limit;
  v_card:=v_card||jsonb_build_object('fixed_power',v_fixed_power);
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
  where s.run_id=v_run and s.level=1
    and choice->>'id'=(v_state#>>'{choices,0,id}');
  if v_choice#>>'{card_reward,fixed_power}' is distinct from v_fixed_power::text
    or nullif(v_choice->'pack_reward','null'::jsonb) is not null then
    raise exception 'The encounter preview must retain the exact modified Power and replace its pack.';
  end if;

  v_response:=public.bf_roguelite_choose_encounter(gen_random_uuid(),(v_choice->>'id')::uuid);
  v_match:=(v_response#>>'{battle,match_id}')::uuid;
  update public.bf_complex_matches
  set status='complete',
    state=jsonb_build_object('winnerUserId',v_user,'players','[]'::jsonb,'turn',6,
      'result',jsonb_build_object('laneTotals','{}'::jsonb))
  where id=v_match;
  v_result:=public.bf_roguelite_settle_match(v_match);
  select * into v_battle from public.bf_complex_roguelite_battles where match_id=v_match;
  select c.id into v_owned_card_id
  from public.cards c where c.owner_id=v_user and c.source_catalog_id=v_catalog_id;
  select copy.copy_id into v_copy_id
  from public.bf_complex_roguelite_card_copies copy
  where copy.run_id=v_run and copy.source_card_id=v_owned_card_id
  order by copy.copy_number desc limit 1;
  select r.card_modifiers->v_copy_id::text into v_modifier
  from public.bf_complex_roguelite_runs r where r.id=v_run;
  select public.bf_roguelite_card_json(c,v_modifier,1) into v_run_card
  from public.cards c where c.id=v_owned_card_id;

  if v_result#>>'{last_result,card_rewards,0,fixed_power}' is distinct from v_fixed_power::text
    or v_owned_card_id is null
    or v_copy_id is null
    or v_modifier->>'fixed_power' is distinct from v_fixed_power::text
    or v_run_card#>>'{run_modifier,fixed_power}' is distinct from v_fixed_power::text
    or (select c.power from public.cards c where c.id=v_owned_card_id) is distinct from v_catalog_power
    or v_battle.encounter_reward is not null then
    raise exception 'Settlement must keep fixed Power on the run copy, return it in the receipt, and leave collection Power unchanged.';
  end if;
end
$test$;
rollback;
