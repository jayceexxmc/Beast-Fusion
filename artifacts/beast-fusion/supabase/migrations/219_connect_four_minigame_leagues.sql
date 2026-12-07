begin;

alter table public.bf_mini_rooms drop constraint bf_mini_rooms_game_check;
alter table public.bf_mini_rooms add constraint bf_mini_rooms_game_check
  check (game in ('war','youknow','blackjack','connect_four'));

alter table public.bf_minigame_records drop constraint bf_minigame_records_game_check;
alter table public.bf_minigame_records add constraint bf_minigame_records_game_check
  check (game in ('youknow','blackjack','chess','checkers','beastdoku','connect_four'));

alter table public.bf_minigame_weeks drop constraint bf_minigame_weeks_game_check;
alter table public.bf_minigame_weeks add constraint bf_minigame_weeks_game_check
  check (game in ('blackjack','chess','checkers','beastdoku','animalquiz','connect_four'));

alter table public.bf_minigame_league_progress drop constraint bf_minigame_league_progress_game_check;
alter table public.bf_minigame_league_progress add constraint bf_minigame_league_progress_game_check
  check (game in ('youknow','blackjack','chess','checkers','beastdoku','connect_four'));

alter table public.bf_minigame_league_awards drop constraint bf_minigame_league_awards_game_check;
alter table public.bf_minigame_league_awards add constraint bf_minigame_league_awards_game_check
  check (game in ('youknow','blackjack','chess','checkers','beastdoku','connect_four'));

-- Enable Connect Four in the existing secure room/lobby pipeline.
do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);
  needle := 'game not in(''war'',''youknow'',''blackjack'')';
  if strpos(body, needle) = 0 then raise exception 'Unexpected minigame lobby validation'; end if;
  execute replace(body, needle, 'game not in(''war'',''youknow'',''blackjack'',''connect_four'')');
end
$patch$;

-- Add authenticated human results to the existing record, weekly leaderboard,
-- and monthly league reward pipelines. Bot seats remain excluded by the
-- established result trigger.
do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_record_minigame_results()'::regprocedure);
  needle := 'new.game not in(''youknow'',''blackjack'')';
  if strpos(body, needle) = 0 then raise exception 'Unexpected minigame result trigger'; end if;
  execute replace(body, needle, 'new.game not in(''youknow'',''blackjack'',''connect_four'')');
end
$patch$;

do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_minigame_weekly_record()'::regprocedure);
  needle := 'new.game not in(''blackjack'',''chess'',''checkers'',''beastdoku'')';
  if strpos(body, needle) = 0 then raise exception 'Unexpected weekly minigame result trigger'; end if;
  execute replace(body, needle, 'new.game not in(''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'')');
end
$patch$;

do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_minigame_league_record()'::regprocedure);
  needle := 'new.game not in(''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'')';
  if strpos(body, needle) = 0 then raise exception 'Unexpected monthly minigame league trigger'; end if;
  body := replace(body, needle, 'new.game not in(''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'')');
  needle := 'when ''checkers'' then ''Checkers'' else ''Beastdoku''';
  if strpos(body, needle) = 0 then raise exception 'Unexpected monthly minigame display names'; end if;
  body := replace(body, needle, 'when ''checkers'' then ''Checkers'' when ''connect_four'' then ''Connect Four'' else ''Beastdoku''');
  execute body;
end
$patch$;

do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  needle := 'p_game not in(''blackjack'',''chess'',''checkers'',''beastdoku'',''animalquiz'')';
  if strpos(body, needle) = 0 then raise exception 'Unexpected weekly leaderboard validation'; end if;
  execute replace(body, needle, 'p_game not in(''blackjack'',''chess'',''checkers'',''beastdoku'',''animalquiz'',''connect_four'')');
end
$patch$;

do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_minigame_league_state()'::regprocedure);
  needle := 'array[''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'']::text[]';
  if strpos(body, needle) = 0 then raise exception 'Unexpected monthly league game list'; end if;
  execute replace(body, needle, 'array[''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'']::text[]');
end
$patch$;

do $patch$
declare body text; needle text;
begin
  body := pg_get_functiondef('public.bf_weekly_leaderboards_refresh(boolean)'::regprocedure);
  needle := 'array[''blackjack'',''chess'',''checkers'',''beastdoku'']';
  if strpos(body, needle) = 0 then raise exception 'Unexpected weekly minigame settlement list'; end if;
  execute replace(body, needle, 'array[''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'']');
end
$patch$;

commit;
