begin;
set local lock_timeout='5s';

-- PostgreSQL runs same-timing triggers alphabetically. Reject finished cards
-- before fusion trait validation can replace the useful eligibility message.
drop trigger if exists bf_reject_variant_fusion_ingredients_insert on public.cards;
drop trigger if exists bf_reject_variant_fusion_ingredients_update on public.cards;
drop trigger if exists aa_reject_finished_fusion_ingredients_insert on public.cards;
drop trigger if exists aa_reject_finished_fusion_ingredients_update on public.cards;

create trigger aa_reject_finished_fusion_ingredients_insert
before insert on public.cards
for each row execute function public.bf_reject_variant_fusion_ingredients();

create trigger aa_reject_finished_fusion_ingredients_update
before update of category,recipe on public.cards
for each row execute function public.bf_reject_variant_fusion_ingredients();

notify pgrst, 'reload schema';
commit;
