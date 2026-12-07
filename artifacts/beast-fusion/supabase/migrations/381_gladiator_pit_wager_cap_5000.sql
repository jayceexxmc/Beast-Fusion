begin;
set local lock_timeout = '5s';

-- Keep the storage constraint wide enough for already-open wagers created
-- under the previous cap. The authoritative action now limits new bets to 5,000.
do $patch$
declare
  definition text;
  changed text;
  old_guard text;
  new_guard text;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old_guard:=$old$wager not between 1 and 10000 then raise exception 'Bet between 1 and 1,000 coins';$old$;
  new_guard:=$new$wager not between 1 and 5000 then raise exception 'Bet must be between 1 and 5,000 coins';$new$;

  if position(old_guard in definition)=0 then
    raise exception 'Unexpected Gladiator Pit wager validation';
  end if;
  changed:=replace(definition,old_guard,new_guard);
  if changed=definition then
    raise exception 'Could not lower the Gladiator Pit wager cap';
  end if;
  execute changed;
end
$patch$;

commit;
