\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_definition text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if position('roguelite_elite_card_reward_729' in v_definition)=0
    or position('v_tier<>5 or lower(a.rarity::text) in' in v_definition)=0
    or position('''rare'',''epic'',''legendary'',''mythical'',''one_of_one''' in v_definition)=0 then
    raise exception 'Elite opponent card offers must only select Rare-or-higher cards.';
  end if;
  if exists (
    select 1
    from public.bf_roguelite_encounter_sets s
    join public.bf_complex_roguelite_runs r on r.id=s.run_id
    cross join lateral jsonb_array_elements(s.choices) choice
    where r.status='active' and s.level=r.level and s.selected_id is null
      and lower(choice->>'difficulty')='elite'
      and nullif(choice->'card_reward','null'::jsonb) is not null
      and lower(coalesce(choice#>>'{card_reward,rarity}','common'))
        not in ('rare','epic','legendary','mythical','one_of_one')
  ) then
    raise exception 'An open Elite encounter still advertises a below-Rare card.';
  end if;
  raise notice 'PASS Elite card rewards are restricted to Rare or higher.';
end
$test$;
rollback;
