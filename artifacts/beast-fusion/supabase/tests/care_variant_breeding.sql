begin;

do $test$
declare
  definition text := pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
begin
  if position('case when c.standalone_variant_id is not null then 500' in definition)=0 then
    raise exception 'Standalone variant cards do not use the 500-food breeding cost';
  end if;
  if position('if c.standalone_variant_id is not null or lower(coalesce(c.rarity' in definition)=0 then
    raise exception 'Standalone variant cards do not receive the 1–4 duplicate breeding roll';
  end if;
  if position('duplicates:=public.bf_random_int(4)+1' in definition)=0 then
    raise exception 'The existing 1–4 duplicate reward roll was not preserved';
  end if;
end
$test$;

rollback;
