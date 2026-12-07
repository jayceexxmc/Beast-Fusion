begin;
set local lock_timeout = '5s';

-- The original coin-credit helper accepts integer amounts. Migration 329 adds
-- bigint support for scaled rewards from uncapped companion levels.
do $migration$
declare
  definition text;
  old_amount text := 'coins bigint:=0;cells bigint:=0;axp bigint:=25;cxp bigint:=10;';
  new_amount text := 'coins integer:=0;cells bigint:=0;axp bigint:=25;cxp bigint:=10;';
begin
  if to_regprocedure('public.bf_credit_coins(uuid,text,text,integer,jsonb)') is null then
    raise exception 'Expected Care Den coin-credit function signature was not found';
  end if;

  definition := pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  if position(old_amount in definition) > 0 then
    definition := replace(definition, old_amount, new_amount);
  elsif position(new_amount in definition) = 0 then
    raise exception 'Unexpected Care Den cleaning amount declaration';
  end if;

  if position('bf_credit_coins(uid,' in definition) = 0 then
    raise exception 'Care Den cleaning coin-credit call was not found';
  end if;

  execute definition;
end
$migration$;

notify pgrst, 'reload schema';
commit;
