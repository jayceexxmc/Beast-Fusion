begin;

create or replace function public.bf_weekly_leaderboard_announce(
 p_game_key text,p_game_title text,p_week_start date,p_metric_label text,p_entries jsonb
) returns integer
language plpgsql security definer
set search_path=public,pg_temp
set TimeZone='America/New_York'
as $$
declare
 v_message_id uuid;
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
   case when nullif(e.value->>'reward','') is not null then ' | '||(e.value->>'reward') else '' end,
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

 v_message_id:=md5('bf-weekly-leaderboard-results:'||p_game_key||':'||p_week_start)::uuid;
 insert into public.bf_inbox_messages(
  id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
 ) values(
  v_message_id,'Weekly Leaderboard',md5('bf-weekly-leaderboard-request:'||p_game_key||':'||p_week_start)::uuid,
  'all',null,p_game_title||' weekly results · '||p_week_start::text,body_text,'[]'::jsonb,
  jsonb_build_object('source','weekly_leaderboard_results','game',p_game_key,'week_start',p_week_start)
 ) on conflict(id) do nothing;

 insert into public.bf_inbox_recipients(user_id,message_id)
  select p.id,v_message_id from public.profiles p
  on conflict(user_id,message_id) do nothing;
 get diagnostics recipient_count=row_count;
 return recipient_count;
end $$;

commit;
