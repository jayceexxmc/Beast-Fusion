begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

update public.bf_complex_ability_catalog
set description='When this card would lose Power, redirect the negative amount to a token on the enemy side of this lane. Further losses go to that token. If it is destroyed or moved, create a replacement token if a slot is open; otherwise this card takes the damage.'
where id='autotomy';

do $$
begin
  if not exists (
    select 1
    from public.bf_complex_ability_catalog
    where id='autotomy'
      and description='When this card would lose Power, redirect the negative amount to a token on the enemy side of this lane. Further losses go to that token. If it is destroyed or moved, create a replacement token if a slot is open; otherwise this card takes the damage.'
  ) then
    raise exception 'Autotomy description was not updated';
  end if;
end;
$$;

notify pgrst,'reload schema';
commit;
