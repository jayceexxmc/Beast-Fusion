begin;
set local lock_timeout = '5s';

alter table public.bf_minigame_daily_first_win_bonus
  drop constraint if exists bf_minigame_daily_first_win_bonus_game_check;

alter table public.bf_minigame_daily_first_win_bonus
  add constraint bf_minigame_daily_first_win_bonus_game_check
  check (game in (
    'youknow',
    'blackjack',
    'chess',
    'checkers',
    'beastdoku',
    'connect_four',
    'trophy_wars',
    'animalquiz',
    'beastpeggle'
  ));

notify pgrst, 'reload schema';
commit;
