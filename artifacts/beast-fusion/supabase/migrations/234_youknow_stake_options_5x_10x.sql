begin;
set local lock_timeout = '5s';

-- Keep rows in existing rooms intact; those rooms may still settle at 4x/8x.
-- Only the server's new-selection allowlist changes to 1x/2x/5x/10x.
alter table public.bf_mini_seats
  drop constraint if exists bf_mini_seats_coin_multiplier_check;
alter table public.bf_mini_seats
  add constraint bf_mini_seats_coin_multiplier_check
  check (coin_multiplier in (1, 2, 4, 5, 8, 10));

do $patch$
declare
  definition text;
  old_choices text := 'not in(''1'',''2'',''4'',''8'')';
  new_choices text := 'not in(''1'',''2'',''5'',''10'')';
  old_choice_message text := 'Choose 1x, 2x, 4x or 8x coin stakes';
  new_choice_message text := 'Choose 1x, 2x, 5x or 10x coin stakes';
begin
  definition := pg_get_functiondef('public.bf_mini_lobby_before_shield_opt_in(text,jsonb)'::regprocedure);
  if position(old_choices in definition) = 0 or position(old_choice_message in definition) = 0 then
    raise exception 'Unexpected YouKnow stake validation; inspect bf_mini_lobby_before_shield_opt_in';
  end if;
  if position('if multiplier=8 then' in definition) = 0
    or position('if r.game=''youknow'' and s.coin_multiplier=8 then' in definition) = 0
    or position('ss.coin_multiplier=8' in definition) = 0 then
    raise exception 'Unexpected high-stakes balance checks; inspect bf_mini_lobby_before_shield_opt_in';
  end if;

  definition := replace(definition, old_choices, new_choices);
  definition := replace(definition, old_choice_message, new_choice_message);
  -- Retain the old 8x balance rule for already-open tables, and apply it to 10x.
  definition := replace(definition, 'if multiplier=8 then', 'if multiplier in(8,10) then');
  definition := replace(definition,
    'if r.game=''youknow'' and s.coin_multiplier=8 then',
    'if r.game=''youknow'' and s.coin_multiplier in(8,10) then');
  definition := replace(definition, 'ss.coin_multiplier=8', 'ss.coin_multiplier in(8,10)');
  definition := replace(definition, '8x YouKnow requires at least 500 coins in your account',
    'Higher-stakes YouKnow options require at least 500 coins in your account');
  definition := replace(definition, 'Every player using 8x YouKnow must have at least 500 coins',
    'Every player using an 8x or 10x YouKnow stake must have at least 500 coins');
  execute definition;
end
$patch$;

do $patch$
declare
  definition text := pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  old_guard text := 's.coin_multiplier=8';
begin
  if (length(definition) - length(replace(definition, old_guard, ''))) / length(old_guard) <> 2 then
    raise exception 'Expected two legacy 8x queue checks in bf_mini_quick_start';
  end if;
  definition := replace(definition, old_guard, 's.coin_multiplier in(8,10)');
  execute definition;
end
$patch$;

notify pgrst, 'reload schema';
commit;
