\set ON_ERROR_STOP on
\if :{?allow_rollback_test}
\else
\echo 'Refusing to run without -v allow_rollback_test=on; this test uses a transaction and rolls it back.'
\quit 3
\endif
begin;
do $$
declare
  player uuid:=gen_random_uuid();
  admin_user uuid:=gen_random_uuid();
  session_id uuid:=gen_random_uuid();
  admin_session uuid:=gen_random_uuid();
  request_id uuid:=gen_random_uuid();
  failed_request uuid:=gen_random_uuid();
  admin_request_one uuid:=gen_random_uuid();
  admin_request_two uuid:=gen_random_uuid();
  published_id uuid:=gen_random_uuid();
  published_token uuid:=gen_random_uuid();
  player_reservation jsonb;
  admin_one jsonb;
  admin_two jsonb;
  issue jsonb;
  result jsonb;
  replay jsonb;
  status jsonb;
  limited boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(player,player||'@ai-devotional.test','{"username":"AiReader"}'),
      (admin_user,admin_user||'@ai-devotional.test','{"username":"AiAdmin"}');
  perform set_config('request.jwt.claim.sub',player::text,true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub',admin_user::text,true);
  perform public.initialize_profile();
  insert into public.bf_admin_users(user_id) values(admin_user);

  status:=public.bf_ai_devotional_status(player);
  assert (status->>'can_generate')::boolean and not (status->>'is_admin')::boolean;
  player_reservation:=public.bf_ai_devotional_reserve(player,failed_request);
  perform public.bf_ai_devotional_release(player,failed_request);
  assert (public.bf_ai_devotional_status(player)->>'can_generate')::boolean,
    'failed generations must release the daily reservation';

  player_reservation:=public.bf_ai_devotional_reserve(player,request_id);
  assert player_reservation->>'status'='reserved';
  assert public.bf_ai_devotional_reserve(player,request_id)->>'devotional_id'=player_reservation->>'devotional_id',
    'retries with the same request ID must reuse the reservation';
  issue:=public.bf_ai_devotional_issue(player,session_id,request_id,'A Daily AI Reflection');
  result:=public.bf_ai_devotional_complete(player,session_id,(issue->>'devotional_id')::uuid,(issue->>'reading_token')::uuid);
  assert (result->>'coins')::integer=1000 and (result->>'account_xp')::integer=1000
    and (result->>'rewarded')::boolean;
  replay:=public.bf_ai_devotional_complete(player,session_id,(issue->>'devotional_id')::uuid,(issue->>'reading_token')::uuid);
  assert (replay->>'already_completed')::boolean and replay->>'coins'='1000',
    'completion retries must return the original receipt without another reward';
  assert not (public.bf_ai_devotional_status(player)->>'can_generate')::boolean,
    'players may generate only one devotional per Eastern day';
  begin
    perform public.bf_ai_devotional_reserve(player,gen_random_uuid());
  exception when raise_exception then
    if sqlerrm like 'You have already created today%' then limited:=true; else raise; end if;
  end;
  assert limited,'a different request ID must not bypass the player daily cap';
  insert into public.bf_devotionals(id,title,author,body,published,created_by,updated_by)
    values(published_id,'A Published Test Devotional','Test Author','A verified test reflection.',true,player,player);
  insert into public.bf_devotional_read_sessions(user_id,session_id,devotional_id,reading_token)
    values(player,session_id,published_id,published_token);
  result:=public.bf_bible_devotional_complete(player,session_id,published_id,published_token);
  assert (result->>'coins')::integer=1000 and (result->>'account_xp')::integer=1000
    and (result->>'ordinal')::integer=2,
    'published devotional rewards stay fixed at 1,000 after earlier completions';
  replay:=public.bf_bible_devotional_complete(player,session_id,published_id,published_token);
  assert (replay->>'already_completed')::boolean and replay->>'coins'='1000',
    'published devotional rewards remain one-time per devotional';
  status:=public.bf_devotional_progress_state(player,0);
  assert (status->>'next_reward')::integer=1000 and (status->>'completed_count')::integer=2,
    'history displays the fixed reward amount while retaining the completion count';

  assert (public.bf_ai_devotional_status(admin_user)->>'can_generate')::boolean
    and (public.bf_ai_devotional_status(admin_user)->>'is_admin')::boolean,
    'admins must not have a daily generation cap';
  admin_one:=public.bf_ai_devotional_reserve(admin_user,admin_request_one);
  admin_two:=public.bf_ai_devotional_reserve(admin_user,admin_request_two);
  issue:=public.bf_ai_devotional_issue(admin_user,admin_session,admin_request_one,'Admin Daily Bonus');
  result:=public.bf_ai_devotional_complete(admin_user,admin_session,(issue->>'devotional_id')::uuid,(issue->>'reading_token')::uuid);
  assert (result->>'coins')::integer=1000 and (result->>'account_xp')::integer=1000
    and (result->>'rewarded')::boolean;
  issue:=public.bf_ai_devotional_issue(admin_user,admin_session,admin_request_two,'Admin Extra Reflection');
  result:=public.bf_ai_devotional_complete(admin_user,admin_session,(issue->>'devotional_id')::uuid,(issue->>'reading_token')::uuid);
  assert (result->>'coins')::integer=1000 and (result->>'account_xp')::integer=1000
    and (result->>'rewarded')::boolean,
    'admins receive the fixed reward for every distinct generated devotional they complete';
  assert (select completed_count=2 from public.bf_devotional_progress where user_id=admin_user);
  assert (select count(*)=2 from public.bf_devotional_completions where user_id=admin_user);
end $$;
rollback;
