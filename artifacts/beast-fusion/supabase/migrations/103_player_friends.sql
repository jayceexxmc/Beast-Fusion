begin;

create table public.bf_friendships(
 requester_id uuid not null references auth.users(id) on delete cascade,
 addressee_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in('pending','accepted')),
 created_at timestamptz not null default clock_timestamp(),
 accepted_at timestamptz,
 primary key(requester_id,addressee_id),
 check(requester_id<>addressee_id)
);
create unique index bf_friendships_one_row_per_pair
 on public.bf_friendships(least(requester_id,addressee_id),greatest(requester_id,addressee_id));
create index bf_friendships_addressee_pending on public.bf_friendships(addressee_id,created_at desc) where status='pending';
create index bf_friendships_requester_pending on public.bf_friendships(requester_id,created_at desc) where status='pending';
alter table public.bf_friendships enable row level security;
revoke all on public.bf_friendships from public,anon,authenticated;

alter table public.bf_inbox_messages drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages add constraint bf_inbox_messages_action_path_check
 check(action_path is null or action_path in('/collection','/care','/friends')
  or action_path~'^/admin[?]review=[0-9a-f-]{36}$'
  or action_path~'^/raid[?]event=[0-9a-f-]{36}$');

create function public.bf_friends_state() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();friend_list jsonb;incoming_list jsonb;outgoing_list jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,
   'level',p.level,'total_xp',p.total_xp,'wins',p.wins,'losses',p.losses,'matches_played',p.matches_played,
   'collection_size',coalesce((select sum(c.copies) from public.cards c where c.owner_id=p.id),0),
   'created_at',f.accepted_at) order by lower(p.username)),'[]'::jsonb)
 into friend_list
 from public.bf_friendships f join public.profiles p on p.id=case when f.requester_id=uid then f.addressee_id else f.requester_id end
 where f.status='accepted' and (f.requester_id=uid or f.addressee_id=uid);

 select coalesce(jsonb_agg(jsonb_build_object(
   'user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,
   'level',p.level,'created_at',f.created_at) order by f.created_at),'[]'::jsonb)
 into incoming_list
 from public.bf_friendships f join public.profiles p on p.id=f.requester_id
 where f.addressee_id=uid and f.status='pending';

 select coalesce(jsonb_agg(jsonb_build_object(
   'user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,
   'level',p.level,'created_at',f.created_at) order by f.created_at),'[]'::jsonb)
 into outgoing_list
 from public.bf_friendships f join public.profiles p on p.id=f.addressee_id
 where f.requester_id=uid and f.status='pending';

 return jsonb_build_object('friends',friend_list,'incoming',incoming_list,'outgoing',outgoing_list);
end $$;

create function public.bf_friend_send_request(p_username text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();target uuid;target_name text;caller_name text;f public.bf_friendships;msg uuid;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if nullif(trim(p_username),'') is null then raise exception 'Enter a username';end if;
 select id,username into target,target_name from public.profiles
  where lower(username)=lower(trim(p_username));
 if target is null then raise exception 'No player was found with that username';end if;
 if target=uid then raise exception 'You cannot send a friend request to yourself';end if;
 perform pg_advisory_xact_lock(hashtextextended(least(uid::text,target::text)||':'||greatest(uid::text,target::text),824));
 select * into f from public.bf_friendships
  where (requester_id=uid and addressee_id=target) or (requester_id=target and addressee_id=uid)
  for update;
 if f.status='accepted' then return jsonb_build_object('status','already_friends','username',target_name);end if;
 if f.status='pending' then
  if f.requester_id=target and f.addressee_id=uid then
   update public.bf_friendships set status='accepted',accepted_at=clock_timestamp()
    where requester_id=target and addressee_id=uid;
   select username into caller_name from public.profiles where id=uid;
   insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
    values(caller_name,gen_random_uuid(),'player',target,'Friend request accepted',
     caller_name||' accepted your friend request. You can now view each other''s profiles.','[]',
     jsonb_build_object('friend_user_id',uid),'/friends') returning id into msg;
   insert into public.bf_inbox_recipients(user_id,message_id) values(target,msg);
   return jsonb_build_object('status','accepted','username',target_name);
  end if;
  return jsonb_build_object('status','pending','username',target_name);
 end if;

 insert into public.bf_friendships(requester_id,addressee_id) values(uid,target);
 select username into caller_name from public.profiles where id=uid;
 insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
  values(caller_name,gen_random_uuid(),'player',target,'Friend request',
   caller_name||' sent you a friend request. Open Friends to accept or decline.','[]',
   jsonb_build_object('friend_user_id',uid),'/friends') returning id into msg;
 insert into public.bf_inbox_recipients(user_id,message_id) values(target,msg);
 return jsonb_build_object('status','sent','username',target_name);
end $$;

create function public.bf_friend_accept(p_requester uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();caller_name text;friend_name text;msg uuid;
begin
 if uid is null then raise exception 'Sign in required';end if;
 update public.bf_friendships set status='accepted',accepted_at=clock_timestamp()
  where requester_id=p_requester and addressee_id=uid and status='pending';
 if not found then raise exception 'Friend request is no longer available';end if;
 select username into caller_name from public.profiles where id=uid;
 select username into friend_name from public.profiles where id=p_requester;
 insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
  values(caller_name,gen_random_uuid(),'player',p_requester,'Friend request accepted',
   caller_name||' accepted your friend request. You can now view each other''s profiles.','[]',
   jsonb_build_object('friend_user_id',uid),'/friends') returning id into msg;
 insert into public.bf_inbox_recipients(user_id,message_id) values(p_requester,msg);
 return public.bf_friends_state();
end $$;

create function public.bf_friend_decline(p_requester uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 delete from public.bf_friendships where requester_id=p_requester and addressee_id=uid and status='pending';
 if not found then raise exception 'Friend request is no longer available';end if;
 return public.bf_friends_state();
end $$;

create function public.bf_friend_remove(p_friend uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 delete from public.bf_friendships where status='accepted'
  and ((requester_id=uid and addressee_id=p_friend) or (requester_id=p_friend and addressee_id=uid));
 if not found then raise exception 'Friend was not found';end if;
 return public.bf_friends_state();
end $$;

create function public.bf_friend_profile(p_friend uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();result jsonb;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_friend=uid or not exists(select 1 from public.bf_friendships f where f.status='accepted'
  and ((f.requester_id=uid and f.addressee_id=p_friend) or (f.requester_id=p_friend and f.addressee_id=uid))) then
  raise exception 'Friend profile is unavailable';end if;
 select jsonb_build_object('user_id',p.id,'username',p.username,'avatar_url',p.avatar_url,
  'avatar_border',p.avatar_border,'avatar_hat',p.avatar_hat,'level',p.level,'total_xp',p.total_xp,
  'wins',p.wins,'losses',p.losses,'matches_played',p.matches_played,
  'collection_size',coalesce((select sum(c.copies) from public.cards c where c.owner_id=p.id),0))
 into result from public.profiles p where p.id=p_friend;
 if result is null then raise exception 'Friend profile is unavailable';end if;
 return result;
end $$;

revoke all on function public.bf_friends_state(),public.bf_friend_send_request(text),
 public.bf_friend_accept(uuid),public.bf_friend_decline(uuid),public.bf_friend_remove(uuid),
 public.bf_friend_profile(uuid) from public,anon;
grant execute on function public.bf_friends_state(),public.bf_friend_send_request(text),
 public.bf_friend_accept(uuid),public.bf_friend_decline(uuid),public.bf_friend_remove(uuid),
 public.bf_friend_profile(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
