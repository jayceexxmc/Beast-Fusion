begin;
do $$
declare category_check text;
begin
  select pg_get_constraintdef(oid)
    into category_check
    from pg_constraint
   where conrelid='public.cards'::regclass
     and conname='cards_category_check'
     and contype='c';
  assert category_check is not null;
  assert category_check like '%Animal%';
  assert category_check like '%Fusion%';
  assert category_check like '%Fakimal%';
end $$;
rollback;
