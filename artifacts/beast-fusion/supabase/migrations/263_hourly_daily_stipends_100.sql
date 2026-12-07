begin;

do $migration$
declare
  updated_rows integer;
begin
  update public.bf_economy_rules
  set hourly=100,daily=100;

  get diagnostics updated_rows = row_count;
  if updated_rows <> 1 then
    raise exception 'Expected to update exactly one economy rules row; updated %',updated_rows;
  end if;
end
$migration$;

commit;
