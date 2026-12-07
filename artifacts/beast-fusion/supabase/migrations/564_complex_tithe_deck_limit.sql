begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $$
declare updated_rows integer;
begin
  update public.bf_complex_ability_catalog
  set deck_limit=4,
      description='Limit 4 per deck. Each turn while in hand, transfer this card’s Power to the highest-Power card in your hand.'
  where id='tithe';
  get diagnostics updated_rows = row_count;
  if updated_rows=0 then
    raise exception 'Tithe ability was not found in the Complex Mode ability catalog';
  end if;
end;
$$;

notify pgrst,'reload schema';
commit;
