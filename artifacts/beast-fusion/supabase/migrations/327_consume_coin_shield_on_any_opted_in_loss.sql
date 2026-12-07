begin;
set local lock_timeout = '5s';

do $patch$
declare
  definition text;
  anchor text;
  replacement text;
  matches integer;
begin
  definition := pg_get_functiondef(
    'public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure
  );

  anchor := 'IF amount<0 AND s.coin_shield_opt_in AND public.bf_coin_shield_consume(s.user_id,';
  replacement := 'IF outcome=''loss'' AND s.coin_shield_opt_in AND public.bf_coin_shield_consume(s.user_id,';
  matches := (length(definition) - length(replace(definition, anchor, ''))) / length(anchor);
  if matches <> 1 then
    raise exception 'Expected one YouKnow loss-only shield guard, found %', matches;
  end if;
  definition := replace(definition, anchor, replacement);

  anchor := 'protected:=-amount; amount:=0;';
  replacement := 'protected:=greatest(0,-amount); IF amount<0 THEN amount:=0; END IF;';
  matches := (length(definition) - length(replace(definition, anchor, ''))) / length(anchor);
  if matches <> 1 then
    raise exception 'Expected one YouKnow shield protection amount, found %', matches;
  end if;
  definition := replace(definition, anchor, replacement);

  execute definition;
end;
$patch$;

notify pgrst, 'reload schema';
commit;
