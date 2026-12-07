begin;

set search_path = public, pg_temp;

update public.bf_complex_ability_catalog
set description = 'Ignore lane-factor placement restrictions, including Heavyweight Lane’s extra action cost. Movement penalties still apply. Mythical Phase cards cannot be destroyed.'
where id = 'phase';

do $$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id = 'phase'
      and description = 'Ignore lane-factor placement restrictions, including Heavyweight Lane’s extra action cost. Movement penalties still apply. Mythical Phase cards cannot be destroyed.'
  ) then
    raise exception 'Phase catalog description must explain Mythical destruction immunity.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;
