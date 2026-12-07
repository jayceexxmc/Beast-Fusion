-- Allow a one-player Blackjack room that pits only the human against the dealer.
-- Existing multiplayer rooms and matchmaking capacities are unchanged.
begin;

alter table public.bf_mini_rooms
  drop constraint if exists bf_mini_rooms_capacity_check;
alter table public.bf_mini_rooms
  add constraint bf_mini_rooms_capacity_check check (capacity in (1, 2, 4));

do $migration$
declare
  definition text;
  old_capacity_check text := $old$or cap not in(2,4) then$old$;
  new_capacity_check text := $new$or cap not in(1,2,4) or (cap=1 and game<>'blackjack') then$new$;
begin
  select pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure)
    into definition;
  if definition is null then
    raise exception 'Could not find bf_mini_lobby_core(text,jsonb)';
  end if;
  if position(old_capacity_check in definition) > 0 then
    definition := replace(definition, old_capacity_check, new_capacity_check);
    execute definition;
  elsif position(new_capacity_check in definition) = 0 then
    raise exception 'Unexpected room capacity validation in bf_mini_lobby_core';
  end if;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
