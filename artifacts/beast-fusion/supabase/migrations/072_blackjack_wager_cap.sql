-- Let private, public, and quick-match Blackjack tables accept wagers up to 1,000.
-- Existing rooms and settled match results remain unchanged.
alter table public.bf_mini_seats drop constraint if exists bf_mini_seats_bet_check;
alter table public.bf_mini_seats
  add constraint bf_mini_seats_bet_check check (bet between 1 and 1000);

do $$
declare
  definition text;
begin
  select pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure)
    into definition;
  if definition is null then
    raise exception 'Could not find the expected Blackjack wager check in bf_mini_lobby_core';
  end if;
  if definition like '%amount not between 1 and 100 then%' then
    definition := replace(definition, 'amount not between 1 and 100 then', 'amount not between 1 and 1000 then');
    definition := replace(definition, 'Bet must be between 1 and 100 coins', 'Bet must be between 1 and 1000 coins');
    execute definition;
  elsif definition not like '%amount not between 1 and 1000 then%' then
    raise exception 'Could not find the expected Blackjack wager check in bf_mini_lobby_core';
  end if;

  select pg_get_functiondef('public.bf_mini_lobby_before_stakes(text,jsonb)'::regprocedure)
    into definition;
  if definition is null then
    raise exception 'Could not find the expected matchmaking wager checks in bf_mini_lobby_before_stakes';
  end if;
  if definition like '%bet not between 1 and 100 or%' then
    definition := replace(definition, 'bet not between 1 and 100 or', 'bet not between 1 and 1000 or');
    execute definition;
  elsif definition not like '%bet not between 1 and 1000 or%' then
    raise exception 'Could not find the expected matchmaking wager checks in bf_mini_lobby_before_stakes';
  end if;
end;
$$;
