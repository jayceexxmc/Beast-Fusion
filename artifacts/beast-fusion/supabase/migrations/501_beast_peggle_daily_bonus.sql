begin;

do $patch$
declare
  definition text;
  old_clause text:='p_game not in(''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'',''connect_four'',''trophy_wars'',''animalquiz'')';
  new_clause text:='p_game not in(''youknow'',''blackjack'',''chess'',''checkers'',''beastdoku'',''beastpeggle'',''connect_four'',''trophy_wars'',''animalquiz'')';
begin
  definition:=pg_get_functiondef(
    'public.bf_award_minigame_daily_first_win(uuid,text,uuid,timestamp with time zone)'::regprocedure
  );
  if position(old_clause in definition)=0 then
    raise exception 'Unexpected daily first-win allowlist; Beast Peggle was not registered';
  end if;
  execute replace(definition,old_clause,new_clause);
end
$patch$;

notify pgrst,'reload schema';
commit;
