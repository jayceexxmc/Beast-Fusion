begin;
set local lock_timeout='5s';

alter table public.cards
  drop constraint if exists cards_category_check;

alter table public.cards
  add constraint cards_category_check
  check (category in ('Animal', 'Fusion', 'Fakimal'));

notify pgrst, 'reload schema';
commit;
