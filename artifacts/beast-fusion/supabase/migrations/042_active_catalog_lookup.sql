begin;
-- Inline this indexed lookup rather than calling a security-definer function
-- for every species on every economy/odds scan. The same retirement policy and
-- view columns/permissions are preserved.
create or replace view public.bf_active_animal_catalog as
 select a.* from public.bf_animal_catalog a
 left join public.bf_shared_defaults d on d.identity='animal:'||a.id
 where not coalesce(d.retired,false);
commit;
