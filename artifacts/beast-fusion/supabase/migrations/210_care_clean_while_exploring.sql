begin;
-- Remove only the exploration restriction. Preserve per-pet cooldowns,
-- ownership, profile/companion locks, reward scaling and idempotent receipts.
do $migration$
declare
 definition text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
 old_guard text:=$old$if a.exploration is not null then raise exception 'Bring your companion home before cleaning';end if;$old$;
 new_marker text:='-- Cleaning is allowed during exploration; leave the trip untouched.';
begin
 if strpos(definition,old_guard)>0 then
  execute replace(definition,old_guard,new_marker);
 elsif strpos(definition,new_marker)=0 then
  raise exception 'Unexpected cleaning implementation; inspect the current function before removing its exploration restriction.';
 end if;
end $migration$;
notify pgrst,'reload schema';
commit;
