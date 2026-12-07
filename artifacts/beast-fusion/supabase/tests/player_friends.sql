\set ON_ERROR_STOP on
begin;
do $test$
declare
 a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();
 an text:='FriendA'||left(gen_random_uuid()::text,8);
 bn text:='FriendB'||left(gen_random_uuid()::text,8);
 sent jsonb;state jsonb;profile jsonb;inbox_count integer;friends_count integer;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (a,a||'@friend-test.invalid',jsonb_build_object('username',an)),
  (b,b||'@friend-test.invalid',jsonb_build_object('username',bn));
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.initialize_profile();
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform public.initialize_profile();

 perform set_config('request.jwt.claim.sub',a::text,true);
 sent:=public.bf_friend_send_request(bn);
 assert sent->>'status'='sent';
 sent:=public.bf_friend_send_request(bn);
 assert sent->>'status'='pending';
 select count(*) into inbox_count from public.bf_inbox_messages m
  join public.bf_inbox_recipients r on r.message_id=m.id
  where m.target_id=b and r.user_id=b and m.title='Friend request' and m.action_path='/friends';
 assert inbox_count=1;

 perform set_config('request.jwt.claim.sub',b::text,true);
 state:=public.bf_friends_state();
 assert jsonb_array_length(state->'incoming')=1;
 state:=public.bf_friend_accept(a);
 assert jsonb_array_length(state->'friends')=1;
 profile:=public.bf_friend_profile(a);
 assert profile->>'user_id'=a::text and profile->>'username'=an;

 perform set_config('request.jwt.claim.sub',a::text,true);
 state:=public.bf_friends_state();
 assert jsonb_array_length(state->'friends')=1;
 select count(*) into inbox_count from public.bf_inbox_messages m
  join public.bf_inbox_recipients r on r.message_id=m.id
  where m.target_id=a and r.user_id=a and m.title='Friend request accepted' and m.action_path='/friends';
 assert inbox_count=1;
 state:=public.bf_friend_remove(b);
 assert jsonb_array_length(state->'friends')=0;

 assert has_function_privilege('authenticated','public.bf_friends_state()','EXECUTE');
 assert not has_function_privilege('anon','public.bf_friends_state()','EXECUTE');
 assert not has_table_privilege('authenticated','public.bf_friendships','SELECT');
 assert (select relrowsecurity from pg_class where oid='public.bf_friendships'::regclass);
 raise notice 'PASS: username requests, Inbox notices, acceptance, friend-only profile access, removal, and restrictive grants.';
end $test$;
rollback;
