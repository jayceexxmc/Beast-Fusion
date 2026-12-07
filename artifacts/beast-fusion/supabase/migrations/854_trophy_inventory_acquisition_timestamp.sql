begin;

do $migration$
declare
  definition text;
  old_fragment text;
  new_fragment text;
begin
  definition := pg_get_functiondef('public.bf_trophy_state()'::regprocedure);
  old_fragment := $patch$'monochrome_quantity',p.monochrome_quantity$patch$;
  new_fragment := $patch$'monochrome_quantity',p.monochrome_quantity,'acquired_at',p.acquired_at$patch$;

  if position(new_fragment in definition) = 0 then
    if position(old_fragment in definition) = 0 then
      raise exception 'Could not safely locate owned trophies in bf_trophy_state';
    end if;
    definition := replace(definition, old_fragment, new_fragment);
    execute definition;
  end if;
end
$migration$;

notify pgrst, 'reload schema';
commit;
