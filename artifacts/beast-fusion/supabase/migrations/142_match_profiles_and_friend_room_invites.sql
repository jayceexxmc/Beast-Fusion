begin;

-- Keep the existing safe destinations and add narrowly validated room links.
alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check
  check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/minigames/join[?]token=[0-9a-f]{64}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
  );

-- One invite message per sender, friend, and room; repeated requests return the
-- original notification rather than filling the recipient's Inbox with copies.
create unique index if not exists bf_inbox_room_friend_invite_once
  on public.bf_inbox_messages (
    sender_id,
    target_id,
    (request_payload->>'room_type'),
    (request_payload->>'room_id')
  )
  where request_payload->>'friend_room_invite' = 'true';

create function public.bf_friend_room_invite(p_room_type text, p_room uuid, p_friend uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  sender_name text;
  room_title text;
  msg uuid;
  target_path text;
  body_text text;
  mini public.bf_mini_rooms;
  raid public.bf_room_raids;
  occupied integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_room is null or p_friend is null or p_friend = uid then raise exception 'Choose a room and another player'; end if;
  if p_room_type is null or p_room_type not in ('minigame','raid') then raise exception 'Choose a minigame or raid room'; end if;
  if not exists (
    select 1 from public.bf_friendships f
    where f.status = 'accepted'
      and ((f.requester_id = uid and f.addressee_id = p_friend)
        or (f.requester_id = p_friend and f.addressee_id = uid))
  ) then raise exception 'You can only invite accepted friends'; end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'room-friend-invite:' || uid::text || ':' || p_friend::text || ':' || p_room_type || ':' || p_room::text, 771
  ));

  select username into sender_name from public.profiles where id = uid;
  if sender_name is null then raise exception 'Your player profile is unavailable'; end if;

  if p_room_type = 'minigame' then
    select * into mini from public.bf_mini_rooms where id = p_room for share;
    if mini.id is null or mini.status <> 'waiting' or mini.expires_at <= clock_timestamp() or mini.kind = 'quick' then
      raise exception 'This minigame room is no longer accepting invitations';
    end if;
    if not exists (
      select 1 from public.bf_mini_seats
      where room_id = p_room and user_id = uid and not is_bot and not forfeited
    ) then raise exception 'Join the minigame room before inviting friends'; end if;
    if exists (
      select 1 from public.bf_mini_seats where room_id = p_room and user_id = p_friend and not forfeited
    ) then raise exception 'Your friend is already in this room'; end if;
    select count(*) into occupied from public.bf_mini_seats
      where room_id = p_room and not forfeited and (user_id is not null or is_bot);
    if occupied >= mini.capacity then raise exception 'This minigame room is full'; end if;
    target_path := '/minigames/join?token=' || mini.invite_token;
    room_title := case mini.game when 'youknow' then 'YouKnow' when 'blackjack' then 'Blackjack' else 'Minigame' end;
    body_text := sender_name || ' invited you to a waiting ' || room_title || ' room. Open this message to join.';
  else
    select * into raid from public.bf_room_raids where id = p_room for share;
    if raid.id is null or raid.status <> 'active' then raise exception 'This raid room is no longer active'; end if;
    if not exists (
      select 1 from public.bf_room_raid_members
      where room_id = p_room and user_id = uid and status = 'active'
    ) then raise exception 'Join the raid room before inviting friends'; end if;
    if exists (
      select 1 from public.bf_room_raid_members
      where room_id = p_room and user_id = p_friend and status = 'active'
    ) then raise exception 'Your friend is already in this raid'; end if;
    target_path := '/raids?code=' || raid.code;
    room_title := raid.title;
    body_text := sender_name || ' invited you to the raid "' || raid.title || '".';
    if raid.summoned then body_text := body_text || ' Joining this summoned raid costs 2,000 coins.'; end if;
    body_text := body_text || ' Open this message to review and join.';
  end if;

  select id into msg
  from public.bf_inbox_messages
  where sender_id = uid and target_id = p_friend
    and request_payload->>'friend_room_invite' = 'true'
    and request_payload->>'room_type' = p_room_type
    and request_payload->>'room_id' = p_room::text;
  if msg is not null then
    return jsonb_build_object('id',msg,'sent',false,'already_sent',true);
  end if;

  insert into public.bf_inbox_messages(
    sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
  ) values (
    uid,sender_name,gen_random_uuid(),'player',p_friend,
    left('Room invitation · ' || room_title,120),left(body_text,4000),'[]'::jsonb,
    jsonb_build_object('friend_room_invite','true','room_type',p_room_type,'room_id',p_room),
    target_path
  ) returning id into msg;
  insert into public.bf_inbox_recipients(user_id,message_id) values(p_friend,msg);
  return jsonb_build_object('id',msg,'sent',true,'already_sent',false);
end $$;

create function public.bf_minigame_opponent_profile(p_room uuid, p_opponent uuid)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid := auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_room is null or p_opponent is null or p_opponent = uid
    or not exists (
      select 1
      from public.bf_mini_rooms r
      join public.bf_mini_seats me on me.room_id = r.id and me.user_id = uid and not me.is_bot
      join public.bf_mini_seats opponent on opponent.room_id = r.id
        and opponent.user_id = p_opponent and not opponent.is_bot
      where r.id = p_room and r.status = 'completed' and r.game in ('youknow','blackjack')
    )
  then raise exception 'That player profile is not available for this match'; end if;

  select jsonb_build_object(
    'user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,
    'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,'level',p.level,'total_xp',p.total_xp,
    'wins',p.wins,'losses',p.losses,'matches_played',p.matches_played,
    'collection_size',coalesce((select sum(c.copies) from public.cards c where c.owner_id=p.id),0)
  ) into result
  from public.profiles p where p.id = p_opponent;
  if result is null then raise exception 'That player profile is unavailable'; end if;
  return result;
end $$;

revoke all on function public.bf_friend_room_invite(text,uuid,uuid),
  public.bf_minigame_opponent_profile(uuid,uuid) from public,anon;
grant execute on function public.bf_friend_room_invite(text,uuid,uuid),
  public.bf_minigame_opponent_profile(uuid,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
