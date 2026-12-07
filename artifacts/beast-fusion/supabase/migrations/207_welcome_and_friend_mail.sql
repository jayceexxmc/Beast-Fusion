begin;

-- Account-wide dismissal; the guide itself is one shared Inbox message.
create table if not exists public.bf_player_welcome_config (
 singleton boolean primary key default true check(singleton),
 owner_id uuid references auth.users(id) on delete set null,
 message_id uuid references public.bf_inbox_messages(id) on delete set null
);
create table if not exists public.bf_player_welcome_state (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 dismissed_at timestamptz
);
alter table public.bf_player_welcome_config enable row level security;
alter table public.bf_player_welcome_state enable row level security;
revoke all on public.bf_player_welcome_config,public.bf_player_welcome_state from public,anon,authenticated;

do $seed$
declare owner uuid; message uuid;
begin
 if not exists(select 1 from public.bf_player_welcome_config where singleton) then
  select id into strict owner from public.profiles where lower(username)='joel crespo';
  insert into public.bf_inbox_messages(sender_name,request_id,audience,title,body,gifts,request_payload)
  values('The Crespo Family',gen_random_uuid(),'all','Welcome to Beast Fusion · How to play',
   $guide$Collect, earn and grow
Play games to earn coins, spend them on cards, and build your collection. Collect cosmetics to give your favorite cards their own style.

Create your own fusions
Use rare Fusion Cells in the Fusion Lab to combine ingredients into unique creatures. Upload your own custom artwork, keep your fusion in your collection, and play with it!

Battle Arena: six quick rounds
Arena is a quick-paced, six-round card match. Each round has objectives: score points by matching them with your cards’ Power, elements and other stats.

Ranks, leaderboards and extra goodies
Many modes—including Chess, Checkers, Battle Arena, Beastdoku, Blackjack and more—offer ranks or leaderboards. Climb the ranks, make a name for yourself, and earn extra rewards.

Explore the Bestiary
The Bestiary is where you can look through the cards currently available in the game and find your next collecting goal.

Raise pets in the Care Den
Level up your pets, including your animal cards. Send them exploring for loot, breed duplicates for fusing, or take them into raids to fight alongside players around the world and earn rewards!

Keep growing
Account levels and pet levels have no maximum. Grind as much as you like, at your own pace!

Rest and read in the Bible Hub
Spend time reading devotionals or the Word of God. You can still earn reading rewards while you take time to read and reflect.

Stay connected
New players automatically start as friends with Joel Crespo so he can follow their public game progress. You can remove the friendship at any time. Send private Inbox messages to your current friends from Friends or your Inbox.

Enjoy the game! From the Crespo Family$guide$,'[]','{"kind":"welcome_guide"}')
  returning id into message;
  insert into public.bf_player_welcome_config(singleton,owner_id,message_id) values(true,owner,message);
 end if;
end $seed$;

create or replace function public.bf_new_player_welcome() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $fn$
declare config public.bf_player_welcome_config;
begin
 select * into config from public.bf_player_welcome_config where singleton;
 insert into public.bf_player_welcome_state(user_id) values(new.id) on conflict do nothing;
 if config.message_id is not null then
  insert into public.bf_inbox_recipients(user_id,message_id)
   values(new.id,config.message_id) on conflict do nothing;
 end if;
 if config.owner_id is not null and config.owner_id<>new.id then
  insert into public.bf_friendships(requester_id,addressee_id,status,accepted_at)
   values(config.owner_id,new.id,'accepted',clock_timestamp()) on conflict do nothing;
 end if;
 return new;
end $fn$;
drop trigger if exists bf_new_player_welcome on public.profiles;
create trigger bf_new_player_welcome after insert on public.profiles
 for each row execute function public.bf_new_player_welcome();

-- Install the trigger before backfilling so concurrent signups cannot miss delivery.
-- Existing players receive the guide, but automatic friendship is for NEW profiles.
insert into public.bf_player_welcome_state(user_id)
 select id from public.profiles on conflict do nothing;
insert into public.bf_inbox_recipients(user_id,message_id)
 select s.user_id,c.message_id from public.bf_player_welcome_state s
 cross join public.bf_player_welcome_config c where c.message_id is not null
 on conflict do nothing;

create or replace function public.bf_welcome_state_get() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $fn$
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 return jsonb_build_object('dismissed',coalesce(
  (select dismissed_at is not null from public.bf_player_welcome_state where user_id=auth.uid()),false));
end $fn$;
create or replace function public.bf_welcome_dismiss() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $fn$
begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 update public.bf_player_welcome_state set dismissed_at=coalesce(dismissed_at,clock_timestamp())
  where user_id=auth.uid();
 if not found then raise exception 'Your player profile is still loading. Please try again.'; end if;
 return '{"ok":true}'::jsonb;
end $fn$;

create index if not exists bf_friend_mail_rate on public.bf_inbox_messages(sender_id,sent_at desc)
 where request_payload->>'kind'='friend_message';
create or replace function public.bf_friend_inbox_send(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $fn$
declare uid uuid:=auth.uid(); target uuid; req uuid; heading text; content text;
 canonical jsonb; previous public.bf_inbox_messages; message uuid; caller text;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object'
  or p_payload-array['request_id','target_id','title','body']<>'{}'::jsonb
  or jsonb_typeof(p_payload->'title') is distinct from 'string'
  or jsonb_typeof(p_payload->'body') is distinct from 'string'
 then raise exception 'Send a text message only; gifts and sender overrides are not allowed.'; end if;
 target:=(p_payload->>'target_id')::uuid; req:=(p_payload->>'request_id')::uuid;
 heading:=regexp_replace(p_payload->>'title','^[[:space:]]+|[[:space:]]+$','','g');
 content:=regexp_replace(p_payload->>'body','^[[:space:]]+|[[:space:]]+$','','g');
 if target is null or req is null or target=uid then raise exception 'Choose another player from your friends.'; end if;
 if length(heading) not between 1 and 120 or length(content) not between 1 and 2000
 then raise exception 'Use a title of 1–120 characters and a message of 1–2,000 characters.'; end if;
 canonical:=jsonb_build_object('kind','friend_message','target_id',target,'title',heading,'body',content);
 -- Serializes retries and the sending limit, without locking wallets or rewards.
 perform pg_advisory_xact_lock(hashtextextended('bf_friend_mail:'||uid::text,0));
 select * into previous from public.bf_inbox_messages where sender_id=uid and request_id=req;
 if found then
  if previous.request_payload<>canonical then raise exception 'This request was already used for a different message.'; end if;
  return jsonb_build_object('id',previous.id,'already_applied',true);
 end if;
 perform 1 from public.bf_friendships where status='accepted'
  and ((requester_id=uid and addressee_id=target) or(requester_id=target and addressee_id=uid))
  for share;
 if not found then raise exception 'Only current friends can send each other Inbox messages.'; end if;
 if (select count(*) from public.bf_inbox_messages where sender_id=uid
  and request_payload->>'kind'='friend_message' and sent_at>clock_timestamp()-interval '1 minute')>=10
 then raise exception 'Please wait. You can send up to 10 friend messages per minute.'; end if;
 select username into caller from public.profiles where id=uid;
 if caller is null then raise exception 'Player profile unavailable'; end if;
 insert into public.bf_inbox_messages(sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)
  values(uid,caller,req,'player',target,heading,content,'[]',canonical) returning id into message;
 insert into public.bf_inbox_recipients(user_id,message_id) values(target,message);
 return jsonb_build_object('id',message,'already_applied',false);
end $fn$;

-- Preserve the existing Inbox envelope and all existing action-path allowlists.
create or replace function public.bf_inbox_list(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $fn$
declare uid uuid:=auth.uid();page integer:=greatest(0,least(coalesce(p_page,0),1000000));
begin
 if uid is null then raise exception 'Sign in required';end if;
 return jsonb_build_object('page',page,
  'total',(select count(*) from public.bf_inbox_recipients where user_id=uid),
  'unread',(select count(*) from public.bf_inbox_recipients where user_id=uid and read_at is null),
  'unclaimed',(select count(*) from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id where r.user_id=uid and r.claimed_at is null and jsonb_array_length(m.gifts)>0),
  'messages',(select coalesce(jsonb_agg(x.data order by x.sent_at desc,x.id),'[]') from(
   select m.sent_at,m.id,jsonb_build_object('id',m.id,'title',m.title,'body',m.body,'action_path',m.action_path,'sender_name',m.sender_name,
    'friend_sender_id',case when m.request_payload->>'kind'='friend_message' then m.sender_id else null end,
    'sent_at',m.sent_at,'audience',m.audience,'read_at',r.read_at,'claimed_at',r.claimed_at,'rewards',r.rewards,
    'gifts',(select coalesce(jsonb_agg(g.value-'template'),'[]') from jsonb_array_elements(m.gifts)g)) data
   from public.bf_inbox_recipients r join public.bf_inbox_messages m on m.id=r.message_id
   where r.user_id=uid order by m.sent_at desc,m.id limit 20 offset page*20)x));
end $fn$;

-- Private friend mail must not appear in the admin broadcast delivery report.
create or replace function public.bf_inbox_sent(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $fn$
begin
 if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 return jsonb_build_object('total',(select count(*) from public.bf_inbox_messages where request_payload->>'kind' is distinct from 'friend_message'),
  'messages',(select coalesce(jsonb_agg(x.data order by x.sent_at desc,x.id),'[]') from(
   select m.sent_at,m.id,jsonb_build_object('id',m.id,'title',m.title,'body',m.body,'sender_name',m.sender_name,'audience',m.audience,
    'sent_at',m.sent_at,'gifts',(select coalesce(jsonb_agg(g.value-'template'),'[]') from jsonb_array_elements(m.gifts)g),
    'recipients',(select count(*) from public.bf_inbox_recipients where message_id=m.id),
    'read_count',(select count(*) from public.bf_inbox_recipients where message_id=m.id and read_at is not null),
    'claimed_count',(select count(*) from public.bf_inbox_recipients where message_id=m.id and claimed_at is not null)) data
   from public.bf_inbox_messages m where m.request_payload->>'kind' is distinct from 'friend_message'
   order by m.sent_at desc,m.id limit 20 offset greatest(0,least(coalesce(p_page,0),1000000))*20)x));
end $fn$;

revoke all on function public.bf_new_player_welcome(),public.bf_welcome_state_get(),public.bf_welcome_dismiss(),
 public.bf_friend_inbox_send(jsonb),public.bf_inbox_list(integer),public.bf_inbox_sent(integer) from public,anon,authenticated;
grant execute on function public.bf_welcome_state_get(),public.bf_welcome_dismiss(),
 public.bf_friend_inbox_send(jsonb),public.bf_inbox_list(integer),public.bf_inbox_sent(integer) to authenticated;
notify pgrst,'reload schema';
commit;
