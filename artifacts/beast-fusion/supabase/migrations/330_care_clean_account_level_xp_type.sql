begin;
set local lock_timeout = '5s';

-- Account XP is stored as integer in profiles. Keep the level lookup on that
-- supported type while Care Den's pet-scaled reward remains bigint.
do $care$
declare
  definition text;
  old_call text := 'level=public.level_for_xp(total_xp+axp)';
  new_call text := 'level=public.level_for_xp((total_xp+axp)::integer)';
begin
  if to_regprocedure('public.level_for_xp(integer)') is null then
    raise exception 'Expected account level calculation was not found';
  end if;

  definition := pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  if position(old_call in definition) > 0 then
    definition := replace(definition, old_call, new_call);
  elsif position(new_call in definition) = 0 then
    raise exception 'Unexpected Care Den account-level update';
  end if;

  execute definition;
end
$care$;

notify pgrst, 'reload schema';
commit;
