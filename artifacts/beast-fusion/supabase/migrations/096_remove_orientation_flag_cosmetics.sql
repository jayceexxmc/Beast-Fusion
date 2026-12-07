begin;

-- These styles have no owned copies. Do not remove player inventory if that
-- changes between the preflight and this transaction.
do $$
begin
 if exists(select 1 from public.bf_cosmetic_items where key in('flag-pride-progress','flag-trans-pride','flag-nonbinary-pride')) then
  raise exception 'Flag styles are owned; retire them without deleting player inventory instead';
 end if;
 delete from public.bf_cosmetic_catalog where key in('flag-pride-progress','flag-trans-pride','flag-nonbinary-pride');
end $$;

-- Ordinary rainbow cosmetics and national flags remain available.
commit;
