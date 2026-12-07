begin;
set local lock_timeout='5s';
-- Admin crate settings already permit 0..100000 food. The original
-- opening receipt still capped food at 10, rejecting valid configured rewards.
-- Preserve the full rolled reward; do not clamp food or change crate settings.
alter table public.bf_crate_openings
 drop constraint if exists bf_crate_openings_food_check;
alter table public.bf_crate_openings
 add constraint bf_crate_openings_food_check check(food between 0 and 100000) not valid;
alter table public.bf_crate_openings
 validate constraint bf_crate_openings_food_check;
notify pgrst,'reload schema';
commit;
