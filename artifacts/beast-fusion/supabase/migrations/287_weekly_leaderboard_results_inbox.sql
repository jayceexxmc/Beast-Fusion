begin;

-- Weekly public rankings are longer than a normal message written by a player
-- or admin. Keep bf_inbox_send's own 4,000-character validation unchanged.
alter table public.bf_inbox_messages
 drop constraint bf_inbox_messages_body_check;
alter table public.bf_inbox_messages
 add constraint bf_inbox_messages_body_check check(length(body)<=20000);

create function public.bf_weekly_leaderboard_announce(
 p_game_key text,p_game_title text,p_week_start date,p_metric_label text,p_entries jsonb
) returns integer
language plpgsql security definer
set search_path=public,pg_temp
set TimeZone='America/New_York'
as $$
declare
 message_id uuid;
 body_text text;
 standings text;
 entry_count integer;
 recipient_count integer;
begin
 if p_game_key is null or length(p_game_key) not between 1 and 40
  or p_game_title is null or length(p_game_title) not between 1 and 80
  or p_week_start is null or extract(isodow from p_week_start)<>1
  or p_metric_label is null or length(p_metric_label) not between 1 and 40
  or jsonb_typeof(p_entries) is distinct from 'array' then
  raise exception 'Invalid weekly leaderboard announcement';
 end if;
 select count(*)::integer into entry_count from jsonb_array_elements(p_entries);
 if entry_count=0 then return 0;end if;
 if entry_count>100 then raise exception 'Weekly leaderboard announcements are limited to the top 100';end if;

 select string_agg(
   '#'||(e.value->>'position')||' '||
   left(regexp_replace(coalesce(nullif(btrim(e.value->>'username'),''),'Player'),'[[:cntrl:]]+',' ','g'),32)||
   case when char_length(regexp_replace(coalesce(nullif(btrim(e.value->>'username'),''),'Player'),'[[:cntrl:]]+',' ','g'))>32 then '…' else '' end||
   ' — '||to_char((e.value->>'score')::numeric,'FM999,999,999,999,999,999,999')||' '||p_metric_label||
   case when nullif(e.value->>'reward','') is not null then ' | '||e.value->>'reward' else '' end,
   E'\n' order by (e.value->>'position')::integer
 ) into standings
 from jsonb_array_elements(p_entries) e(value)
 where (e.value->>'position')::integer between 1 and 100
  and (e.value->>'score') ~ '^[0-9]+$';

 if standings is null or entry_count<>(select count(*) from jsonb_array_elements(p_entries) e(value)
   where (e.value->>'position') ~ '^[0-9]+$'
    and (e.value->>'position')::integer between 1 and 100
    and (e.value->>'score') ~ '^[0-9]+$'
    and nullif(e.value->>'username','') is not null) then
  raise exception 'Weekly leaderboard entries are incomplete';
 end if;

 body_text:=p_game_title||' weekly results · week of '||p_week_start||
  ' (America/New_York).'||E'\n'||
  'Weekly prizes were delivered to qualifying players. Final top-100 standings include rank, player, score and prize:'||
  E'\n'||standings;
 if length(body_text)>20000 then raise exception 'Weekly leaderboard results exceed the Inbox message limit';end if;

 message_id:=md5('bf-weekly-leaderboard-results:'||p_game_key||':'||p_week_start)::uuid;
 insert into public.bf_inbox_messages(
  id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
 ) values(
  message_id,'Weekly Leaderboard',md5('bf-weekly-leaderboard-request:'||p_game_key||':'||p_week_start)::uuid,
  'all',null,p_game_title||' weekly results · '||p_week_start::text,body_text,'[]'::jsonb,
  jsonb_build_object('source','weekly_leaderboard_results','game',p_game_key,'week_start',p_week_start)
 ) on conflict(id) do nothing;

 insert into public.bf_inbox_recipients(user_id,message_id)
  select p.id,message_id from public.profiles p
  on conflict(user_id,message_id) do nothing;
 get diagnostics recipient_count=row_count;
 return recipient_count;
end $$;

revoke all on function public.bf_weekly_leaderboard_announce(text,text,date,text,jsonb)
 from public,anon,authenticated,service_role;

-- Send the standings to every current player in the same transaction as the
-- existing YouKnow prize messages and week settlement.
do $migration$
declare definition text;needle text;insertion text;
begin
 definition:=pg_get_functiondef('public.bf_youknow_weekly_settle()'::regprocedure);
 needle:='update public.bf_youknow_weeks set settled_at=clock_timestamp() where week_start=w.week_start;';
 if strpos(definition,'bf_weekly_leaderboard_announce(')>0 or strpos(definition,needle)=0 then
  raise exception 'Unexpected or already-patched YouKnow weekly settlement definition';
 end if;
 insertion:=$patch$
  perform public.bf_weekly_leaderboard_announce(
   'youknow','YouKnow',w.week_start,'coins won',
   (select coalesce(jsonb_agg(jsonb_build_object(
     'position',t.final_position,'username',p.username,'score',t.won_coins,
     'reward',to_char((public.bf_youknow_weekly_reward(t.final_position)->>'coins')::numeric,'FM999,999,999,999,999,999,999')||
      ' Coins + '||(public.bf_youknow_weekly_reward(t.final_position)->>'mythics')||
      case when public.bf_youknow_weekly_reward(t.final_position)->>'mythics'='1' then ' Mythic Animal' else ' Mythic Animals' end
    ) order by t.final_position),'[]'::jsonb)
    from public.bf_youknow_weekly_entries t
    join public.profiles p on p.id=t.user_id
    where t.week_start=w.week_start and t.final_position between 1 and 100)
  );
$patch$;
 execute replace(definition,needle,insertion||chr(10)||needle);

 definition:=pg_get_functiondef('public.bf_minigame_weekly_settle()'::regprocedure);
 needle:='update public.bf_minigame_weeks set settled_at=clock_timestamp() where game=w.game and week_start=w.week_start;';
 if strpos(definition,'bf_weekly_leaderboard_announce(')>0 or strpos(definition,needle)=0 then
  raise exception 'Unexpected or already-patched minigame weekly settlement definition';
 end if;
 insertion:=$patch$
  perform public.bf_weekly_leaderboard_announce(
   w.game,title,w.week_start,
   case when w.game='blackjack' then 'coins won'
    when w.game in('animalquiz','bibletrivia') then 'best correct-answer streak'
    when w.game='beastdoku' then 'puzzles cleared'
    else 'wins' end,
   (select coalesce(jsonb_agg(jsonb_build_object(
     'position',t.final_position,'username',p.username,
     'score',case when w.game='blackjack' then t.won_coins else t.wins end,
     'reward',to_char((public.bf_youknow_weekly_reward(t.final_position)->>'coins')::numeric,'FM999,999,999,999,999,999,999')||
      ' Coins + '||(public.bf_youknow_weekly_reward(t.final_position)->>'mythics')||
      case when public.bf_youknow_weekly_reward(t.final_position)->>'mythics'='1' then ' Mythic Animal' else ' Mythic Animals' end||
      case when w.game='animalquiz' and t.final_position<=10 then ' + 1 Blessed Crate' else '' end
    ) order by t.final_position),'[]'::jsonb)
    from public.bf_minigame_weekly_entries t
    join public.profiles p on p.id=t.user_id
    where t.game=w.game and t.week_start=w.week_start and t.final_position between 1 and 100)
  );
$patch$;
 if strpos(definition,'when ''connect_four'' then ''Connect Four''')=0 then
  needle:='when ''bibletrivia'' then ''Bible Trivia'' else ''Checkers'' end;';
  if strpos(definition,needle)=0 then raise exception 'Unexpected minigame title map';end if;
  definition:=replace(definition,needle,'when ''bibletrivia'' then ''Bible Trivia'' when ''connect_four'' then ''Connect Four'' else ''Checkers'' end;');
 end if;
 needle:='update public.bf_minigame_weeks set settled_at=clock_timestamp() where game=w.game and week_start=w.week_start;';
 if strpos(definition,needle)=0 then raise exception 'Unexpected minigame weekly settlement after title update';end if;
 execute replace(definition,needle,insertion||chr(10)||needle);

 definition:=pg_get_functiondef('public.bf_ranked_settle()'::regprocedure);
 needle:='insert into public.bf_ranked_weeks values(wk,clock_timestamp(),results);done:=done+1;';
 if strpos(definition,'bf_weekly_leaderboard_announce(')>0 or strpos(definition,needle)=0 then
  raise exception 'Unexpected or already-patched Ranked weekly settlement definition';
 end if;
 insertion:=$patch$
  perform public.bf_weekly_leaderboard_announce(
   'ranked','Battle Arena',wk,'wins',
   (select coalesce(jsonb_agg(jsonb_build_object(
     'position',(r.value->>'position')::integer,'username',p.username,'score',(r.value->>'wins')::integer,
     'reward',to_char((r.value->>'coins')::numeric,'FM999,999,999,999,999,999,999')||' Coins + '||
      (r.value->>'fusion_cells')||' Fusion Cells + '||(r.value->>'mythic_plus')||' Mythic+'||
      case when coalesce((r.value->>'unique_crates')::integer,0)>0 then ' + '||(r.value->>'unique_crates')||' Unique Crates' else '' end||
      case when (r.value->>'position')::integer=1 then ' + Champion bonus' else '' end
    ) order by (r.value->>'position')::integer),'[]'::jsonb)
    from jsonb_array_elements(results) r(value)
    join public.profiles p on p.id=(r.value->>'user_id')::uuid
    where r.value ? 'position')
  );
$patch$;
 execute replace(definition,needle,insertion||chr(10)||needle);
end $migration$;

commit;
