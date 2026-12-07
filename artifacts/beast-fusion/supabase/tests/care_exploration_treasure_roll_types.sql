\set ON_ERROR_STOP on
begin;

do $test$
declare
  function_source text := pg_get_functiondef(
    'public.bf_care_exploration_action(text,jsonb)'::regprocedure
  );
begin
  assert (
    length(function_source) - length(replace(function_source, 'random()::numeric', ''))
  ) / length('random()::numeric') = 3,
    'Exploration treasure rolls must match the numeric award-function arguments';

  -- EXPLAIN validates PostgreSQL function resolution without running the
  -- award function or changing treasure inventory.
  execute $sql$
    explain select public.bf_care_treasure_award(
      null::uuid, null::uuid, null::text, null::text, null::integer,
      random()::numeric, random()::numeric, random()::numeric
    )
  $sql$;

  raise notice 'PASS: exploration treasure rolls resolve against the numeric award function';
end
$test$;

rollback;
