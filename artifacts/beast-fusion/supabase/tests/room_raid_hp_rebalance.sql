do $test$
declare
  expected record;
  actual jsonb;
  options jsonb := public.bf_room_raid_difficulty_options();
begin
  for expected in
    select *
    from (values
      ('easy', 25000::bigint, 1250::bigint, 1000::bigint, 1::bigint),
      ('normal', 50000::bigint, 2500::bigint, 2000::bigint, 2::bigint),
      ('hard', 100000::bigint, 5000::bigint, 3000::bigint, 3::bigint),
      ('legendary', 250000::bigint, 12500::bigint, 5000::bigint, 4::bigint),
      ('nightmare', 500000::bigint, 25000::bigint, 10000::bigint, 5::bigint)
    ) as tiers(difficulty, base_hp, hp_per_pet_level, reward_amount, cells)
  loop
    actual := public.bf_room_raid_difficulty_config(expected.difficulty);
    if (actual->>'base_hp')::bigint <> expected.base_hp
      or (actual->>'hp_per_pet_level')::bigint <> expected.hp_per_pet_level
    then
      raise exception 'Wrong HP settings for %: %', expected.difficulty, actual;
    end if;
    if (actual->'base_rewards'->>'coins')::bigint <> expected.reward_amount
      or (actual->'base_rewards'->>'account_xp')::bigint <> expected.reward_amount
      or (actual->'base_rewards'->>'pet_xp')::bigint <> expected.reward_amount
      or (actual->'base_rewards'->>'cells')::bigint <> expected.cells
    then
      raise exception 'Base rewards changed for %: %', expected.difficulty, actual->'base_rewards';
    end if;
    if not exists (
      select 1
      from jsonb_array_elements(options) tier_option(value)
      where value->>'id' = expected.difficulty
        and (value->>'base_hp')::bigint = expected.base_hp
        and (value->>'hp_per_pet_level')::bigint = expected.hp_per_pet_level
    ) then
      raise exception 'Difficulty options do not expose the rebalanced % tier', expected.difficulty;
    end if;
  end loop;
end
$test$;
