begin;

create or replace function public.bf_weekly_minigame_consolation(p_game text,p_week date)
returns integer
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
  participant record;
  inbox_message_id uuid;
  sender_key uuid;
  request_key uuid;
  board_title text;
  awarded integer:=0;
begin
  board_title:=case when p_game='youknow' then 'YouKnow'
    else public.bf_minigame_weekly_board_title(p_game) end;

  for participant in
    select user_id from public.bf_weekly_board_participants(p_game,p_week) order by user_id
  loop
    inbox_message_id:=null;
    sender_key:=participant.user_id;
    request_key:=md5('weekly-minigame-consolation:'||p_game||':'||p_week||':'||participant.user_id)::uuid;
    insert into public.bf_inbox_messages(sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
    values(
      sender_key,
      board_title||' Weekly',
      request_key,
      'player',
      participant.user_id,
      board_title||' weekly consolation',
      'Weekly leaderboard prizes were locked because fewer than 100 player profiles were registered when standings settled. You completed a '||
        board_title||' game during the Eastern week of '||p_week||'. Claim 2,000 coins as your consolation reward.',
      jsonb_build_array(jsonb_build_object('kind','coins','quantity',2000,'name','Coins')),
      jsonb_build_object('source','weekly_minigame_consolation','game',p_game,'week_start',p_week)
    ) on conflict(sender_id,request_id) do nothing returning id into inbox_message_id;

    if inbox_message_id is null then
      select id into inbox_message_id from public.bf_inbox_messages
      where sender_id=sender_key and request_id=request_key;
    end if;
    if inbox_message_id is null then raise exception 'Weekly consolation message could not be stored';end if;

    insert into public.bf_inbox_recipients(user_id,message_id)
      values(participant.user_id,inbox_message_id) on conflict(user_id,message_id) do nothing;
    awarded:=awarded+1;
  end loop;

  return awarded;
end
$function$;

revoke all on function public.bf_weekly_minigame_consolation(text,date) from public,anon,authenticated;

do $patch$
declare
  body text;
  old_text text:='order by m.created_at desc limit 1';
  new_text text:='order by m.sent_at desc limit 1';
begin
  body:=pg_get_functiondef('public.bf_minigame_weekly_state(text,date)'::regprocedure);
  if position(old_text in body)>0 then
    body:=replace(body,old_text,new_text);
    execute body;
  end if;

  body:=pg_get_functiondef('public.bf_youknow_weekly_state(date)'::regprocedure);
  if position(old_text in body)>0 then
    body:=replace(body,old_text,new_text);
    execute body;
  end if;
end;
$patch$;

notify pgrst,'reload schema';
commit;
