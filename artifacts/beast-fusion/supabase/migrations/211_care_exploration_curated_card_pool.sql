begin;
-- Exploration must respect the same reversible public-art curation as crates.
-- Do not change the active catalog globally: special reward-fusion ingredients
-- deliberately have a separate eligibility policy.
do $migration$
declare
 definition text:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 old_pool text:='select * into t from public.bf_active_animal_catalog catalog';
 new_pool text:='select * into t from public.bf_crate_animal_pool catalog';
begin
 if strpos(definition,old_pool)>0 then
  execute replace(definition,old_pool,new_pool);
 elsif strpos(definition,new_pool)=0 then
  raise exception 'Unexpected exploration reward implementation; inspect the current selector before changing its eligibility pool.';
 end if;
end $migration$;
notify pgrst,'reload schema';
commit;
