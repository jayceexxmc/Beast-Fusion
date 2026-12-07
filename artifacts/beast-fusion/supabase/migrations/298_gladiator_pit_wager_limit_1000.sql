begin;

-- Restrict new bets through the authoritative action RPC. Keep the existing
-- table check intact so already-open bets above the new limit can still settle.
do $migration$
declare
  definition text;
  old_limit text := $old$if wager is null or wager not between 1 and 3000 then raise exception 'Bet between 1 and 3,000 coins';end if;$old$;
  new_limit text := $new$if wager is null or wager not between 1 and 1000 then raise exception 'Bet between 1 and 1,000 coins';end if;$new$;
begin
  definition := pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  if position(new_limit in definition) = 0 then
    if length(definition) - length(replace(definition, old_limit, '')) <> length(old_limit) then
      raise exception 'Could not uniquely find the current Gladiator Pit wager limit';
    end if;
    definition := replace(definition, old_limit, new_limit);
  end if;
  execute definition;
end
$migration$;

notify pgrst, 'reload schema';
commit;
