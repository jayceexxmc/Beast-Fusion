begin;

-- Weekly Ranked prizes become active only after the game has at least 100
-- registered player profiles. Keep weekly standings and permanent league
-- progression available while payouts are locked.
do $patch$
declare
 definition text;
 needle text;
begin
 definition:=pg_get_functiondef('public.bf_ranked_settle()'::regprocedure);
 needle:='cutoff date;';
 if position(needle in definition)=0 then
  raise exception 'Unexpected Ranked settlement declarations';
 end if;
 definition:=replace(definition,needle,'cutoff date;registered_players integer;');

 needle:=$needle$perform pg_advisory_xact_lock(hashtextextended('bf-ranked-week:'||wk,0));$needle$;
 if position(needle in definition)=0 then
  raise exception 'Unexpected Ranked settlement lock';
 end if;
 definition:=replace(definition,needle,needle||chr(10)||$body$
  select count(*)::integer into registered_players from public.profiles;
  if registered_players < 100 then
   results:=jsonb_build_array(jsonb_build_object(
    'rewards_skipped',true,
    'reason','registered_player_threshold',
    'registered_players',registered_players,
    'required_players',100
   ));
   insert into public.bf_ranked_weeks(week_start,settled_at,results)
    values(wk,clock_timestamp(),results);
   done:=done+1;
   continue;
  end if;
$body$);
 execute definition;

 definition:=pg_get_functiondef('public.bf_ranked_state()'::regprocedure);
 needle:='board jsonb;';
 if position(needle in definition)=0 then
  raise exception 'Unexpected Ranked state declarations';
 end if;
 definition:=replace(definition,needle,'board jsonb;registered_players integer;');

 needle:=$needle$return jsonb_set(result,'{leaderboard}',board,true);$needle$;
 if position(needle in definition)=0 then
  raise exception 'Unexpected Ranked state response';
 end if;
 definition:=replace(definition,needle,$body$
  select count(*)::integer into registered_players from public.profiles;
  return jsonb_set(result,'{leaderboard}',board,true)
   || jsonb_build_object(
    'registered_players',registered_players,
    'weekly_reward_threshold',100,
    'weekly_rewards_active',registered_players>=100
   );
$body$);
 execute definition;
end
$patch$;

notify pgrst,'reload schema';
commit;
