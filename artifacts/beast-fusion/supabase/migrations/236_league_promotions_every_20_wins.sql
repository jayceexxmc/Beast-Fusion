begin;

-- Rank promotion cadence is 20 wins per league step. Keep all existing
-- 30-win crate and minigame reward milestones unchanged.
do $$
declare
  definition text;
  prefix text;
  old_thresholds text[] := array['120','90','60','30'];
  new_thresholds text[] := array['80','60','40','20'];
  i integer;
begin
  definition := pg_get_functiondef(
    'public.bf_ranked_state_before_temporary_effects()'::regprocedure
  );
  if strpos(definition, 'least(wins/30,4)') = 0
    or strpos(definition, 'wins<120') = 0
    or strpos(definition, '[wins/30+1]') = 0 then
    raise exception 'Unexpected Ranked state definition; refusing to change promotion thresholds';
  end if;
  definition := replace(definition, 'least(wins/30,4)', 'least(wins/20,4)');
  definition := replace(definition, 'wins<120', 'wins<80');
  definition := replace(definition, '[wins/30+1]', '[wins/20+1]');
  execute definition;

  definition := pg_get_functiondef(
    'public.bf_minigame_league_state()'::regprocedure
  );
  prefix := 'coalesce(p.wins,0)>=';
  for i in 1..array_length(old_thresholds, 1) loop
    if strpos(definition, prefix || old_thresholds[i]) = 0 then
      raise exception 'Unexpected minigame league state definition at % wins', old_thresholds[i];
    end if;
    definition := replace(
      definition,
      prefix || old_thresholds[i],
      prefix || '__rank_' || old_thresholds[i] || '__'
    );
  end loop;
  for i in 1..array_length(old_thresholds, 1) loop
    definition := replace(
      definition,
      prefix || '__rank_' || old_thresholds[i] || '__',
      prefix || new_thresholds[i]
    );
  end loop;
  execute definition;

  definition := pg_get_functiondef(
    'public.bf_minigame_league_record()'::regprocedure
  );
  prefix := 'wins_value>=';
  for i in 1..array_length(old_thresholds, 1) loop
    if strpos(definition, prefix || old_thresholds[i]) = 0 then
      raise exception 'Unexpected minigame league reward definition at % wins', old_thresholds[i];
    end if;
    definition := replace(
      definition,
      prefix || old_thresholds[i],
      prefix || '__rank_' || old_thresholds[i] || '__'
    );
  end loop;
  for i in 1..array_length(old_thresholds, 1) loop
    definition := replace(
      definition,
      prefix || '__rank_' || old_thresholds[i] || '__',
      prefix || new_thresholds[i]
    );
  end loop;
  execute definition;

  definition := pg_get_functiondef(
    'public.bf_arena_bot_league(uuid)'::regprocedure
  );
  prefix := 'wins>=';
  for i in 1..array_length(old_thresholds, 1) loop
    if strpos(definition, prefix || old_thresholds[i]) = 0 then
      raise exception 'Unexpected Arena bot league definition at % wins', old_thresholds[i];
    end if;
    definition := replace(
      definition,
      prefix || old_thresholds[i],
      prefix || '__rank_' || old_thresholds[i] || '__'
    );
  end loop;
  for i in 1..array_length(old_thresholds, 1) loop
    definition := replace(
      definition,
      prefix || '__rank_' || old_thresholds[i] || '__',
      prefix || new_thresholds[i]
    );
  end loop;
  execute definition;

  definition := pg_get_functiondef(
    'public.bf_ranked_bot_league(uuid)'::regprocedure
  );
  prefix := 'count(*)>=';
  for i in 1..array_length(old_thresholds, 1) loop
    if strpos(definition, prefix || old_thresholds[i]) = 0 then
      raise exception 'Unexpected Ranked bot league definition at % wins', old_thresholds[i];
    end if;
    definition := replace(
      definition,
      prefix || old_thresholds[i],
      prefix || '__rank_' || old_thresholds[i] || '__'
    );
  end loop;
  for i in 1..array_length(old_thresholds, 1) loop
    definition := replace(
      definition,
      prefix || '__rank_' || old_thresholds[i] || '__',
      prefix || new_thresholds[i]
    );
  end loop;
  execute definition;
end $$;

commit;
