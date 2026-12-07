create extension if not exists dblink;

do $test$
declare
 sequential_user uuid:=gen_random_uuid();
 parent text;standard_variant uuid;animated_variant uuid;request_id uuid;
 result jsonb;
begin
 -- Keep the normal token-cost and retry checks on the post-164 schema.
 insert into auth.users(id,email,raw_user_meta_data)
 values(sequential_user,sequential_user||'@animated-sequential.test.invalid','{"username":"AnimatedSeq"}');
 perform set_config('request.jwt.claim.sub',sequential_user::text,true);
 perform public.initialize_profile();
 insert into public.bf_ranked_inventory(user_id,variant_tokens) values(sequential_user,1)
 on conflict(user_id) do update set variant_tokens=1;
 select 'animal:'||id into parent from public.bf_animal_catalog order by id limit 1;
 if parent is null then raise exception 'Animated redemption tests need an animal catalog';end if;
 insert into public.bf_card_variants(parent_identity,label,create_request)
 values(parent,'Standard Redemption Test',gen_random_uuid()) returning id into standard_variant;
 insert into public.bf_card_variants(parent_identity,label,create_request)
 values(parent,'Animated Redemption Test',gen_random_uuid()) returning id into animated_variant;

 result:=public.bf_ranked_action('redeem_variant_token',jsonb_build_object('request_id',gen_random_uuid()));
 assert result->'reward'->'variant'->>'id'=standard_variant::text;
 assert (select variant_tokens=0 from public.bf_ranked_inventory where user_id=sequential_user);

 update public.bf_ranked_inventory set variant_tokens=1 where user_id=sequential_user;
 begin
  perform public.bf_ranked_action('redeem_variant_token',jsonb_build_object('request_id',gen_random_uuid()));
  raise exception 'A standard token redeemed an Animated variant';
 exception when raise_exception then
  assert sqlerrm like 'No eligible undiscovered variant%',
   format('Standard redemption returned the wrong result for an Animated-only pool: %s',sqlerrm);
 end;
 assert (select variant_tokens=1 from public.bf_ranked_inventory where user_id=sequential_user);

 update public.bf_ranked_inventory set variant_tokens=9 where user_id=sequential_user;
 begin
  perform public.bf_ranked_action('redeem_animated_variant',jsonb_build_object('request_id',gen_random_uuid()));
  raise exception 'Nine tokens redeemed an Animated variant';
 exception when raise_exception then
  assert sqlerrm like 'Ten variant tokens%',
   format('A nine-token Animated redemption returned the wrong error: %s',sqlerrm);
 end;
 assert (select variant_tokens=9 from public.bf_ranked_inventory where user_id=sequential_user);

 update public.bf_ranked_inventory set variant_tokens=10 where user_id=sequential_user;
 request_id:=gen_random_uuid();
 result:=public.bf_ranked_action('redeem_animated_variant',jsonb_build_object('request_id',request_id));
 assert result->'reward'->'variant'->>'id'=animated_variant::text;
 assert (select variant_tokens=0 from public.bf_ranked_inventory where user_id=sequential_user);
 result:=public.bf_ranked_action('redeem_animated_variant',jsonb_build_object('request_id',request_id));
 assert (result->>'already_applied')::boolean;
 assert (select variant_tokens=0 from public.bf_ranked_inventory where user_id=sequential_user);

 update public.bf_ranked_inventory set variant_tokens=10 where user_id=sequential_user;
 begin
  perform public.bf_ranked_action('redeem_animated_variant',jsonb_build_object('request_id',gen_random_uuid()));
  raise exception 'An already-discovered Animated variant was redeemed twice';
 exception when raise_exception then
  assert sqlerrm like 'No eligible undiscovered animated variant%',
   format('A second Animated redemption returned the wrong error: %s',sqlerrm);
 end;
 assert (select variant_tokens=10 from public.bf_ranked_inventory where user_id=sequential_user);

 perform set_config('request.jwt.claim.sub','',true);
 delete from public.cards where standalone_variant_id in(
  select id from public.bf_card_variants
  where founder_id=sequential_user and label in('Standard Redemption Test','Animated Redemption Test'));
 delete from public.bf_variant_ownership where user_id=sequential_user;
 delete from public.bf_card_variants where founder_id=sequential_user
  and label in('Standard Redemption Test','Animated Redemption Test');
 delete from auth.users where id=sequential_user;

  raise notice 'PASS: standard/Animated token costs, exhausted pools, idempotent retries and single discovery.';
end $test$;

do $race$
declare
 race_user uuid:=gen_random_uuid();
 race_request_a uuid:=gen_random_uuid();race_request_b uuid:=gen_random_uuid();
 connection_string text;query_a text;query_b text;blocked integer;attempt integer;
 result_a jsonb;result_b jsonb;successful integer;winning_result jsonb;
begin
 -- This block runs after the sequential checks commit, so their transaction-
 -- scoped account and variant locks cannot block the two concurrent requests.
 connection_string:=format('host=%L port=%s dbname=%L user=%L',current_setting('unix_socket_directories'),
  current_setting('port'),current_database(),current_user);
 perform dblink_connect('bf_animated_setup',connection_string||' application_name=bf_animated_setup');
 perform dblink_exec('bf_animated_setup',format($setup$
  do $fixture$
  declare test_user uuid:=%L::uuid;
  begin
   insert into auth.users(id,email,raw_user_meta_data)
    values(test_user,%L,'{"username":"AnimatedRace"}');
   perform set_config('request.jwt.claim.sub',test_user::text,false);
   perform public.initialize_profile();
   insert into public.bf_ranked_inventory(user_id,variant_tokens) values(test_user,10)
    on conflict(user_id) do update set variant_tokens=10;
  end $fixture$;
 $setup$,race_user,race_user||'@animated-race.test.invalid'));
 perform dblink_disconnect('bf_animated_setup');

  -- The two race variants use a different parent from the sequential checks.
 perform dblink_connect('bf_animated_setup',connection_string||' application_name=bf_animated_setup');
 perform dblink_exec('bf_animated_setup',$setup$
  do $fixture$
  declare race_parent text;
  begin
   select 'animal:'||id into race_parent from public.bf_animal_catalog order by id offset 1 limit 1;
   if race_parent is null then raise exception 'Animated concurrency test needs at least two animals';end if;
   insert into public.bf_card_variants(parent_identity,label,create_request)
    values(race_parent,'Animated Race A',gen_random_uuid()),(race_parent,'Animated Race B',gen_random_uuid());
  end $fixture$;
 $setup$);
 perform dblink_disconnect('bf_animated_setup');

 -- Separate sessions need committed fixtures. Hold the per-account action
 -- lock until both RPCs are waiting, then release both requests together.
 perform dblink_connect('bf_animated_blocker',connection_string||' application_name=bf_animated_blocker');
 perform dblink_connect('bf_animated_redemption_a',connection_string||' application_name=bf_animated_redemption_a');
 perform dblink_connect('bf_animated_redemption_b',connection_string||' application_name=bf_animated_redemption_b');
 perform dblink_exec('bf_animated_blocker','begin');
 perform dblink_exec('bf_animated_blocker',format(
  'do $lock$ begin perform pg_advisory_xact_lock(hashtextextended(%L,0)); end $lock$',
  'ranked-action:'||race_user));
 query_a:=format(
  'with auth_context as materialized (select set_config(''request.jwt.claim.sub'',%L,false)) '||
  'select public.bf_ranked_action(''redeem_animated_variant'',jsonb_build_object(''request_id'',%L::uuid)) from auth_context',
  race_user,race_request_a);
 query_b:=format(
  'with auth_context as materialized (select set_config(''request.jwt.claim.sub'',%L,false)) '||
  'select public.bf_ranked_action(''redeem_animated_variant'',jsonb_build_object(''request_id'',%L::uuid)) from auth_context',
  race_user,race_request_b);
 assert dblink_send_query('bf_animated_redemption_a',query_a)=1;
 assert dblink_send_query('bf_animated_redemption_b',query_b)=1;
 for attempt in 1..200 loop
  select count(*) into blocked from pg_stat_activity
  where application_name in('bf_animated_redemption_a','bf_animated_redemption_b')
   and wait_event_type='Lock';
  exit when blocked=2;
  perform pg_sleep(0.01);
 end loop;
 assert blocked=2, 'Both Animated redemption requests should wait at the account lock together';
 perform dblink_exec('bf_animated_blocker','commit');
 select redemption_result into result_a
  from dblink_get_result('bf_animated_redemption_a',false) as t(redemption_result jsonb);
 select redemption_result into result_b
  from dblink_get_result('bf_animated_redemption_b',false) as t(redemption_result jsonb);
 successful:=num_nonnulls(result_a,result_b);
 assert successful=1, 'Exactly one of two simultaneous Animated redemptions should succeed';
 winning_result:=coalesce(result_a,result_b);
 assert winning_result->'reward'->'variant'->>'id' is not null;
 assert (select variant_tokens=0 and variant_tokens>=0
  from public.bf_ranked_inventory where user_id=race_user),
  'Concurrent Animated redemptions must not overspend the ten tokens';
 assert (select count(*)=1 from public.bf_variant_ownership o
  join public.bf_card_variants cv on cv.id=o.variant_id
  where o.user_id=race_user and cv.label in('Animated Race A','Animated Race B')),
  'Exactly one Animated variant should be granted';
 assert (select count(*)=1 from public.bf_card_variants
  where founder_id=race_user and label in('Animated Race A','Animated Race B')
   and discovered_at is not null),
  'Exactly one Animated variant should be discovered';

 perform dblink_disconnect('bf_animated_redemption_a');
 perform dblink_disconnect('bf_animated_redemption_b');
 perform dblink_disconnect('bf_animated_blocker');
 perform dblink_connect('bf_animated_cleanup',connection_string||' application_name=bf_animated_cleanup');
 perform dblink_exec('bf_animated_cleanup',format($cleanup$
  delete from public.cards where standalone_variant_id in(
   select id from public.bf_card_variants where founder_id=%L::uuid and label in('Animated Race A','Animated Race B'));
  delete from public.bf_variant_ownership where user_id=%L::uuid;
  delete from public.bf_card_variants where founder_id=%L::uuid and label in('Animated Race A','Animated Race B');
  delete from auth.users where id=%L::uuid;
 $cleanup$,race_user,race_user,race_user,race_user));
 perform dblink_disconnect('bf_animated_cleanup');
  raise notice 'PASS: concurrent Animated redemptions preserve a nonnegative balance and grant exactly one variant.';
end $race$;
