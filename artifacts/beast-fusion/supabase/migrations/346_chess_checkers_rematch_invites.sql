begin;

-- Let a player invite the human opponent from a completed Chess or Checkers
-- match into a newly-created private rematch room, even if they are not friends.
create function public.bf_mini_rematch_invite(p_previous_room uuid, p_rematch_room uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid := auth.uid();
  previous public.bf_mini_rooms;
  rematch public.bf_mini_rooms;
  opponent_id uuid;
  opponent_name text;
  sender_name text;
  room_title text;
  message_id uuid;
  target_path text;
  body_text text;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_previous_room is null or p_rematch_room is null or p_previous_room=p_rematch_room then
    raise exception 'Choose a completed match and a new rematch room';
  end if;

  select * into previous
  from public.bf_mini_rooms
  where id=p_previous_room
  for share;
  if previous.id is null or previous.status<>'completed' or previous.game not in ('chess','checkers') then
    raise exception 'That completed Chess or Checkers match is no longer available';
  end if;

  if not exists(
    select 1 from public.bf_mini_seats
    where room_id=p_previous_room and user_id=uid and not is_bot
  ) then raise exception 'You did not play in that match'; end if;

  select user_id,username into opponent_id,opponent_name
  from public.bf_mini_seats
  where room_id=p_previous_room and user_id is not null and user_id<>uid and not is_bot
  order by seat
  limit 1;
  if opponent_id is null then raise exception 'A human opponent was not found for that match'; end if;

  select * into rematch
  from public.bf_mini_rooms
  where id=p_rematch_room
  for update;
  if rematch.id is null or rematch.status<>'waiting' or rematch.expires_at<=clock_timestamp()
    or rematch.kind<>'private' or rematch.capacity<>2 or rematch.host_id<>uid or rematch.game<>previous.game
  then raise exception 'The new private rematch room is not available'; end if;
  if not exists(
    select 1 from public.bf_mini_seats
    where room_id=p_rematch_room and user_id=uid and not is_bot and not forfeited
  ) then raise exception 'Join the new rematch room before inviting your opponent'; end if;
  if exists(
    select 1 from public.bf_mini_seats
    where room_id=p_rematch_room and user_id=opponent_id and not forfeited
  ) then raise exception 'Your opponent is already in the new room'; end if;
  if (select count(*) from public.bf_mini_seats where room_id=p_rematch_room and not forfeited)>=rematch.capacity then
    raise exception 'The new rematch room is full'; end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'mini-rematch-invite:'||uid::text||':'||opponent_id::text||':'||p_rematch_room::text, 772
  ));

  select username into sender_name from public.profiles where id=uid;
  if sender_name is null then raise exception 'Your player profile is unavailable'; end if;

  select id into message_id
  from public.bf_inbox_messages
  where sender_id=uid and target_id=opponent_id
    and request_payload->>'friend_room_invite'='true'
    and request_payload->>'room_type'='minigame'
    and request_payload->>'room_id'=p_rematch_room::text;
  if message_id is not null then
    return jsonb_build_object('id',message_id,'sent',false,'already_sent',true,'opponent_name',opponent_name);
  end if;

  room_title:=case previous.game when 'chess' then 'Chess' else 'Checkers' end;
  target_path:='/minigames/join?token='||rematch.invite_token;
  body_text:=sender_name||' invited you to a '||room_title||' rematch. Open this message to join.';
  insert into public.bf_inbox_messages(
    sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
  ) values (
    uid,sender_name,gen_random_uuid(),'player',opponent_id,
    left(room_title||' rematch invitation',120),left(body_text,4000),'[]'::jsonb,
    jsonb_build_object(
      'friend_room_invite','true','room_type','minigame','room_id',p_rematch_room,
      'rematch_invite','true','previous_room_id',p_previous_room
    ),
    target_path
  ) returning id into message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(opponent_id,message_id);
  return jsonb_build_object('id',message_id,'sent',true,'already_sent',false,'opponent_name',opponent_name);
end
$$;

revoke all on function public.bf_mini_rematch_invite(uuid,uuid) from public,anon;
grant execute on function public.bf_mini_rematch_invite(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
