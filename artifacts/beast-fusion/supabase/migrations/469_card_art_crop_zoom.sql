begin;

alter table public.cards
  add column if not exists crop_zoom numeric(4,2) not null default 1.00;

alter table public.cards drop constraint if exists cards_crop_zoom_range;
alter table public.cards add constraint cards_crop_zoom_range
  check (crop_zoom >= 1.00 and crop_zoom <= 2.50);

notify pgrst, 'reload schema';
commit;
