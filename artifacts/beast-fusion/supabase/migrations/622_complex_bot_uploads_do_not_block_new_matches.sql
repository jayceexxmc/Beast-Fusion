begin;
set local lock_timeout = '5s';

do $migration$
declare
  v_definition text;
  v_updated text;
begin
  v_definition := pg_get_functiondef(
    'public.bf_complex_match_create_bot(uuid,uuid)'::regprocedure
  );
  if position('and not m.guest_is_bot' in v_definition) > 0 then
    return;
  end if;

  v_updated := replace(
    v_definition,
    'and m.status not in (''complete'', ''forfeited'')',
    'and m.status not in (''complete'', ''forfeited'')' || chr(10)
      || '      and not m.guest_is_bot'
  );
  if v_updated = v_definition then
    raise exception 'Could not safely update the Complex Mode bot-match guard';
  end if;
  execute v_updated;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
