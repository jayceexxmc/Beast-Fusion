begin;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check
  check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends', '/ranked#custom-card')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
    or action_path ~ '^/minigames/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/gladiator-pit[?]bet=[0-9a-f-]{36}$'
    or action_path ~ '^/online/join[?]token=[a-f0-9]{64}$'
  );

create or replace function public.bf_online_friend_room_invite(p_room uuid, p_friend uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  room_row public.bf_rooms;
  invite_token text;
  sender_name text;
  message_id uuid;
  occupied integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_room is null or p_friend is null or p_friend=uid then
    raise exception 'Choose an Arena room and another player';
  end if;
  if not exists(
    select 1 from public.bf_friendships f
    where f.status='accepted'
      and ((f.requester_id=uid and f.addressee_id=p_friend)
        or (f.requester_id=p_friend and f.addressee_id=uid))
  ) then raise exception 'You can only invite accepted friends'; end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'room-friend-invite:'||uid::text||':'||p_friend::text||':online:'||p_room::text,771
  ));

  select * into room_row from public.bf_rooms where id=p_room for share;
  if room_row.id is null or room_row.status<>'waiting' or room_row.expires_at<=clock_timestamp()
    or room_row.kind='quick' then
    raise exception 'This Arena room is no longer accepting direct invitations';
  end if;
  if not exists(
    select 1 from public.bf_seats
    where room_id=p_room and user_id=uid and not is_bot
  ) then raise exception 'Join the Arena room before inviting friends'; end if;
  if exists(
    select 1 from public.bf_seats
    where room_id=p_room and user_id=p_friend and not is_bot
  ) then raise exception 'Your friend is already in this Arena room'; end if;
  select count(*) into occupied from public.bf_seats where room_id=p_room;
  if occupied>=public.bf_capacity(room_row.mode) then raise exception 'This Arena room is full'; end if;

  select i.token into invite_token
  from public.bf_invites i
  where i.room_id=p_room and not i.revoked and i.expires_at>clock_timestamp();
  if invite_token is null then raise exception 'This Arena room has no active invite link'; end if;

  select username into sender_name from public.profiles where id=uid;
  if sender_name is null then raise exception 'Your player profile is unavailable'; end if;
  select id into message_id
  from public.bf_inbox_messages
  where sender_id=uid and target_id=p_friend
    and request_payload->>'friend_room_invite'='true'
    and request_payload->>'room_type'='online'
    and request_payload->>'room_id'=p_room::text;
  if message_id is not null then
    return jsonb_build_object('id',message_id,'sent',false,'already_sent',true);
  end if;

  insert into public.bf_inbox_messages(
    sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
  ) values(
    uid,sender_name,gen_random_uuid(),'player',p_friend,
    'Arena rematch invitation',
    sender_name||' invited you to an Arena rematch. Choose a deck and join the new room.',
    '[]'::jsonb,
    jsonb_build_object('friend_room_invite','true','room_type','online','room_id',p_room),
    '/online/join?token='||invite_token
  ) returning id into message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(p_friend,message_id);
  return jsonb_build_object('id',message_id,'sent',true,'already_sent',false);
end
$$;

revoke all on function public.bf_online_friend_room_invite(uuid,uuid) from public,anon;
grant execute on function public.bf_online_friend_room_invite(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
