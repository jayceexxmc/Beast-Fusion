begin;

do $patch$
declare
  definition text;
  changed text;
  old_guard text := 'if amount not between 1 and 10000 then raise exception ''Bet must be between 1 and 10,000 coins''; end if;';
  new_guard text := 'if amount not between 1 and 5000 then raise exception ''Bet must be between 1 and 5,000 coins''; end if;';
begin
  definition := pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);
  if position(new_guard in definition) > 0 then
    null;
  elsif position(old_guard in definition) > 0 then
    changed := replace(definition, old_guard, new_guard);
    execute changed;
  else
    raise exception 'Unexpected Blackjack wager limit in bf_mini_lobby_core';
  end if;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_guard text := 'bet not between 1 and 10000';
  new_guard text := 'bet not between 1 and 5000';
  old_count integer;
  new_count integer;
begin
  definition := pg_get_functiondef('public.bf_mini_lobby_before_stakes(text,jsonb)'::regprocedure);
  old_count := (length(definition) - length(replace(definition, old_guard, ''))) / length(old_guard);
  new_count := (length(definition) - length(replace(definition, new_guard, ''))) / length(new_guard);

  if old_count = 2 and new_count = 0 then
    changed := replace(definition, old_guard, new_guard);
    if position(old_guard in changed) > 0
      or (length(changed) - length(replace(changed, new_guard, ''))) / length(new_guard) <> 2 then
      raise exception 'Could not safely lower quick-match Blackjack wager limits';
    end if;
    execute changed;
  elsif old_count = 0 and new_count = 2 then
    null;
  else
    raise exception 'Unexpected quick-match Blackjack wager limits';
  end if;
end
$patch$;

commit;
