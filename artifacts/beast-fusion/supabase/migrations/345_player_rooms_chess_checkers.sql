begin;

-- Open the shared two-player room pipeline for the three board games.
alter table public.bf_mini_rooms
  drop constraint if exists bf_mini_rooms_game_check;
alter table public.bf_mini_rooms
  add constraint bf_mini_rooms_game_check
  check (game in ('war','youknow','blackjack','connect_four','chess','checkers'));

do $patch$
declare
  body text;
  needle text;
begin
  body:=pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);
  needle:=$old$game not in('war','youknow','blackjack','connect_four')$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected minigame allowlist'; end if;
  body:=replace(body,needle,$new$game not in('war','youknow','blackjack','connect_four','chess','checkers')$new$);

  needle:=$old$if game='war' then cap:=2; end if;$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected minigame room capacity rules'; end if;
  body:=replace(body,needle,$new$if game in('chess','checkers') and cap<>2 then
      raise exception 'Chess and Checkers rooms need two players';
    end if;
    if game='war' then cap:=2; end if;$new$);

  needle:=$old$elsif p_action='fill_bots' then$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected bot-fill lobby action'; end if;
  body:=replace(body,needle,$new$elsif p_action='fill_bots' then
        if r.game in('chess','checkers') then raise exception 'Chess and Checkers rooms need two human players'; end if;$new$);
  execute body;

  body:=pg_get_functiondef('public.bf_public_lobbies_before_ranked(text)'::regprocedure);
  needle:=$old$p_game not in('arena','youknow','blackjack')$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected public-room game filter'; end if;
  body:=replace(body,needle,$new$p_game not in('arena','youknow','blackjack','connect_four','chess','checkers')$new$);
  needle:=$old$r.game in('youknow','blackjack')$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected public minigame room filter'; end if;
  body:=replace(body,needle,$new$r.game in('youknow','blackjack','connect_four','chess','checkers')$new$);
  execute body;
end
$patch$;

create or replace function public.bf_minigame_weekly_board_key(
  p_game text,p_mode text,p_difficulty text,p_match_id uuid
) returns text
language plpgsql stable security definer
set search_path=public,pg_temp
as $$
declare
  v_difficulty text := coalesce(nullif(lower(btrim(p_difficulty)),''),nullif(lower(btrim(p_mode)),''));
  v_room_mode text;
  v_room_difficulty text;
  v_has_bot boolean;
begin
  if p_game in ('chess','checkers') then
    if v_difficulty='online' then return p_game||'_online'; end if;
    if exists(
      select 1 from public.bf_mini_rooms room
      where room.id=p_match_id and room.game=p_game and room.capacity=2
        and (select count(*) from public.bf_mini_seats seat
          where seat.room_id=room.id and not seat.is_bot and not seat.forfeited)=2
        and not exists(select 1 from public.bf_mini_seats seat where seat.room_id=room.id and seat.is_bot)
    ) then
      return p_game||'_online';
    end if;
    if v_difficulty in ('easy','normal','hard') then return p_game||'_'||v_difficulty; end if;
    return null;
  elsif p_game='beastdoku' then
    if v_difficulty in ('easiest','easy','normal') then return p_game||'_'||v_difficulty; end if;
    return null;
  elsif p_game='connect_four' then
    select room.mode,room.connect_four_difficulty,
      exists(select 1 from public.bf_mini_seats seat where seat.room_id=room.id and seat.is_bot)
    into v_room_mode,v_room_difficulty,v_has_bot
    from public.bf_mini_rooms room where room.id=p_match_id;
    if coalesce(v_has_bot,false) then
      v_difficulty:=coalesce(nullif(lower(btrim(p_difficulty)),''),nullif(lower(btrim(v_room_difficulty)),''),'normal');
      if v_difficulty in ('easy','normal','hard') then return 'connect_four_'||v_difficulty; end if;
      return 'connect_four_normal';
    end if;
    if v_room_mode is not null then return 'connect_four_online'; end if;
    if v_difficulty in ('easy','normal','hard') then return 'connect_four_'||v_difficulty; end if;
    return 'connect_four_online';
  end if;
  return null;
end $$;

create or replace function public.bf_minigame_weekly_board_title(p_game text) returns text
language sql immutable
set search_path=public,pg_temp
as $$
  select case p_game
    when 'blackjack' then 'Blackjack'
    when 'animalquiz' then 'Animal Art Quiz'
    when 'bibletrivia' then 'Bible Trivia'
    when 'chess_easy' then 'Chess · Easy'
    when 'chess_normal' then 'Chess · Normal'
    when 'chess_hard' then 'Chess · Hard'
    when 'chess_online' then 'Chess · Multiplayer'
    when 'checkers_easy' then 'Checkers · Easy'
    when 'checkers_normal' then 'Checkers · Normal'
    when 'checkers_hard' then 'Checkers · Hard'
    when 'checkers_online' then 'Checkers · Multiplayer'
    when 'beastdoku_easiest' then 'Beastdoku · Easiest'
    when 'beastdoku_easy' then 'Beastdoku · Easy'
    when 'beastdoku_normal' then 'Beastdoku · Normal'
    when 'connect_four_easy' then 'Connect Four · Easy'
    when 'connect_four_normal' then 'Connect Four · Normal'
    when 'connect_four_hard' then 'Connect Four · Hard'
    when 'connect_four_online' then 'Connect Four · Multiplayer'
    when 'chess' then 'Chess · Combined history'
    when 'checkers' then 'Checkers · Combined history'
    when 'beastdoku' then 'Beastdoku · Combined history'
    when 'connect_four' then 'Connect Four · Combined history'
    else 'Minigame'
  end
$$;

alter table public.bf_minigame_weeks
  drop constraint if exists bf_minigame_weeks_game_check;
alter table public.bf_minigame_weeks
  add constraint bf_minigame_weeks_game_check
  check (game in (
    'blackjack','chess','checkers','beastdoku','animalquiz','connect_four','bibletrivia',
    'chess_easy','chess_normal','chess_hard','chess_online',
    'checkers_easy','checkers_normal','checkers_hard','checkers_online',
    'beastdoku_easiest','beastdoku_easy','beastdoku_normal',
    'connect_four_easy','connect_four_normal','connect_four_hard','connect_four_online'
  ));

do $patch$
declare
  body text;
  needle text;
  occurrences integer;
begin
  body:=pg_get_functiondef('public.bf_record_minigame_results()'::regprocedure);
  needle:=$old$case when new.game='connect_four' then new.connect_four_difficulty end$old$;
  if strpos(body,needle)=0 then raise exception 'Unexpected minigame result difficulty mapping'; end if;
  body:=replace(body,needle,$new$case
    when new.game='connect_four' then new.connect_four_difficulty
    when new.game in('chess','checkers') and
      (select count(*) from public.bf_mini_seats seat where seat.room_id=new.id and not seat.is_bot)=2
      then 'online'
  end$new$);
  execute body;

  body:=pg_get_functiondef('public.bf_minigame_weekly_refresh_difficulties()'::regprocedure);
  needle:=$old$'connect_four_online'$old$;
  occurrences:=(length(body)-length(replace(body,needle,'')))/length(needle);
  if occurrences<>2 then raise exception 'Unexpected weekly board refresh lists'; end if;
  body:=replace(body,needle,$new$'connect_four_online','chess_online','checkers_online'$new$);
  execute body;

  body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  needle:=$old$'connect_four_online'$old$;
  occurrences:=(length(body)-length(replace(body,needle,'')))/length(needle);
  if occurrences<>1 then raise exception 'Unexpected weekly board state allowlist'; end if;
  body:=replace(body,needle,$new$'connect_four_online','chess_online','checkers_online'$new$);
  execute body;
end
$patch$;

-- Build the new board rows from completed human-vs-human room results.
select public.bf_minigame_weekly_refresh_difficulties();
notify pgrst,'reload schema';
commit;
