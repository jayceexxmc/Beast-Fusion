\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_definition text := pg_get_functiondef(
    'public.bf_complex_match_create_bot(uuid,uuid)'::regprocedure
  );
begin
  if position('m.status not in (''complete'', ''forfeited'')' in v_definition) = 0
    or position('and not m.guest_is_bot' in v_definition) = 0 then
    raise exception 'A pending bot result must not block another bot match';
  end if;
  if position('Finish or leave your current Complex Mode match first.' in v_definition) = 0 then
    raise exception 'The active human-match guard must remain in place';
  end if;
  raise notice 'PASS: pending bot uploads do not block another bot match; active human matches remain guarded.';
end;
$test$;

rollback;
