begin;

do $fix_public_fallback$
declare
  definition text;
  anchor text := $a$where active
      order by random(),id$a$;
begin
  definition:=pg_get_functiondef('public.bf_trophy_buy(uuid)'::regprocedure);
  if position(anchor in definition)=0 then
    if position($a$where active and is_public
      order by random(),id$a$ in definition)>0 then
      return;
    end if;
    raise exception 'Trophy fallback selection changed; refusing to expose private trophies';
  end if;
  execute replace(definition,anchor,$a$where active and is_public
      order by random(),id$a$);
end
$fix_public_fallback$;

notify pgrst,'reload schema';
commit;
