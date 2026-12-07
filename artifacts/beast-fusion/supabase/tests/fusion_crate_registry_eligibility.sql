begin;
update public.bf_catalog_presentation set art_only=true where singleton;

insert into auth.users(id,email,raw_user_meta_data)
values ('46600000-0000-0000-0000-000000000001','fusion-pool@game.test','{"username":"FusionPoolTest"}');

do $test$
declare
  player_id uuid := '46600000-0000-0000-0000-000000000001';
  crate_key text;
  crate_weights integer[];
  fixture_rarity text;
  fixture_identity text;
  idx integer;
  expected_count integer;
  candidate_count integer;
  config_json jsonb;
  rewards_json jsonb;
begin
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();
  select key,rarity_weights into crate_key,crate_weights
  from public.bf_crate_types where fusion_only and enabled order by key limit 1;
  assert crate_key is not null, 'The Fusion Crate should exist and be enabled.';
  select r.rarity into fixture_rarity
  from unnest(array['common','uncommon','rare','epic','mythical','legendary']) with ordinality r(rarity,ord)
  where crate_weights is null or coalesce(crate_weights[r.ord],0)>0
  order by r.ord limit 1;
  assert fixture_rarity is not null, 'The Fusion Crate needs at least one eligible rarity.';

  for idx in 1..4 loop
    fixture_identity := 'fusion:crate-pool-fixture-' || idx::text;
    insert into public.bf_discoveries(
      kind,identity,name,element,power,rarity,founder_id,founder_username,discovered_at
    ) values (
      'fusion',fixture_identity,'Crate Pool Fusion '||idx::text,'Earth',5,fixture_rarity,
      player_id,'FusionPoolTest',clock_timestamp()
    );
  end loop;

  select count(*)::integer into expected_count
  from public.bf_discoveries d
  where d.kind='fusion'
    and not public.bf_catalog_retired(d.identity)
    and (crate_weights is null or coalesce(
      crate_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'],d.rarity)],0
    )>0);
  select count(*)::integer into candidate_count
  from public.bf_crate_fusion_candidates(player_id,crate_key,false);
  assert candidate_count=expected_count,
    'Every non-retired fusion with a positive configured rarity weight belongs in the new-card pool, even without art.';
  config_json:=public.bf_crate_config(crate_key);
  assert (config_json->>'catalog_size')::integer=expected_count,
    'The Fusion Crate catalog count should include all eligible registry fusions.';
  assert (config_json->>'available')::boolean,
    'A player with eligible fusions should be able to open the Fusion Crate.';

  perform set_config('bf.rank_reward_grant',player_id::text,true);
  insert into public.cards(
    owner_id,name,element,power,category,rarity,species,discovery_identity,
    recipe,copies,fusion_duplicate_confirmed
  )
  select player_id,d.name,d.element,d.power,'Fusion',d.rarity,d.species,d.identity,
    coalesce(d.recipe,'{}'::jsonb),1,true
  from public.bf_discoveries d
  where d.kind='fusion'
    and not public.bf_catalog_retired(d.identity)
    and (crate_weights is null or coalesce(
      crate_weights[array_position(array['common','uncommon','rare','epic','mythical','legendary'],d.rarity)],0
    )>0);

  config_json:=public.bf_crate_config(crate_key);
  assert (config_json->>'unowned_count')::integer=0
    and (config_json->>'guaranteed_new_cards')::integer=0
    and (config_json->>'available')::boolean,
    'When no unowned fusions remain, the crate should stay available if eligible copies can fill it.';
  rewards_json:=public.bf_grant_crate_cards(player_id,crate_key);
  assert jsonb_array_length(rewards_json)=(config_json->>'card_count')::integer,
    'An exhausted new-fusion pool should fill the crate with duplicate fusions.';
  assert not exists(
    select 1 from jsonb_array_elements(rewards_json) reward
    where reward->>'category'<>'Fusion' or (reward->>'copies')::integer<2
  ), 'Fallback rewards should be owned fusion copies, not unrelated animal cards.';

  raise notice 'PASS: Fusion Crate includes all eligible registry fusions and falls back to owned copies when no new ones remain.';
end;
$test$;

rollback;
