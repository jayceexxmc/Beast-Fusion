begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  session_id uuid:=gen_random_uuid();
  request_id uuid:=gen_random_uuid();
  retry_request uuid:=gen_random_uuid();
  miss_request uuid:=gen_random_uuid();
  result_value jsonb;
  retry_value jsonb;
  xp_before bigint;
  xp_after bigint;
  fixture_trophy_id uuid;
  awarded_trophy_id uuid;
  trophy_quantity integer;
  trophy_invaluable_quantity integer;
  trophy_monochrome_quantity integer;
  owned_trophy_count integer;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@playpen-ball.test',jsonb_build_object('username','BallQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  assert c is not null,'The test player needs a starter animal';
  insert into public.bf_trophy_catalog(name,image_path,active,created_by,is_public)
  values('Playpen Ball Catch QA '||left(u::text,8),'catalog/playpen-ball-test.png',true,u,true)
  returning id into fixture_trophy_id;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  result_value:=public.bf_care_playpen_action('start',jsonb_build_object('session_id',session_id,'card_id',c));
  assert (result_value->>'session_active')::boolean,'The Playpen session should be active';

  -- Override randomness only after fixtures are ready; rollback restores the original function.
  execute $ddl$
    create or replace function public.bf_random_int(p_limit integer)
    returns integer language sql volatile set search_path=public,pg_temp as $fixed_roll$
       select case when p_limit=100
         then coalesce(nullif(current_setting('test.playpen_trophy_roll',true),''),'0')::integer
         else 0
       end
    $fixed_roll$
  $ddl$;

  perform set_config('test.playpen_trophy_roll','4',true);
  select xp into xp_before from public.bf_companions where user_id=u and card_id=c;
  result_value:=public.bf_care_playpen_ball_catch(jsonb_build_object(
    'session_id',session_id,'request_id',request_id
  ));
  assert (result_value->>'pet_xp')::integer=5 and (result_value->>'bonus_awarded')::boolean,
    format('A successful ball-play bonus should grant five pet XP: %s',result_value);
  assert (result_value->>'trophy_awarded')::boolean
    and result_value->'trophy'->>'id' is not null,
    format('A 4-of-99 trophy roll should award an unowned trophy: %s',result_value);
  awarded_trophy_id:=(result_value->'trophy'->>'id')::uuid;
  assert exists(
    select 1 from public.bf_trophy_catalog
    where id=awarded_trophy_id and active and is_public
  ),'The ball-find reward must come from the active public trophy pool';
  select owned.quantity,owned.invaluable_quantity,owned.monochrome_quantity
    into trophy_quantity,trophy_invaluable_quantity,trophy_monochrome_quantity
    from public.bf_player_trophies owned
    where owned.user_id=u and owned.trophy_id=awarded_trophy_id;
  assert trophy_quantity=1 and trophy_invaluable_quantity=0 and trophy_monochrome_quantity=0,
    'The find should grant one standard copy of an unowned trophy';
  select xp into xp_after from public.bf_companions where user_id=u and card_id=c;
  assert xp_after=xp_before+5,'The ball-play bonus should be written to the active pet';

  retry_value:=public.bf_care_playpen_ball_catch(jsonb_build_object(
    'session_id',session_id,'request_id',request_id
  ));
  assert retry_value=result_value,'Retrying a ball toss must return its original result';
  select xp into xp_after from public.bf_companions where user_id=u and card_id=c;
  assert xp_after=xp_before+5,'Retrying a ball toss must not grant XP twice';
  select count(*) into owned_trophy_count from public.bf_player_trophies where user_id=u;
  assert owned_trophy_count=1,'Retrying a ball toss must not award a second trophy';

  result_value:=public.bf_care_playpen_ball_catch(jsonb_build_object(
    'session_id',session_id,'request_id',retry_request
  ));
  assert (result_value->>'pet_xp')::integer=0 and (result_value->>'outcome')='cooldown'
    and (result_value->>'cooldown_seconds')::integer>0
    and not (result_value->>'trophy_awarded')::boolean,
    'A second catch inside the cooldown should not roll for more rewards';

  update public.bf_care_playpen_sessions
    set last_ball_catch_at=clock_timestamp()-interval '31 seconds'
    where user_id=u;
  perform set_config('test.playpen_trophy_roll','5',true);
  result_value:=public.bf_care_playpen_ball_catch(jsonb_build_object(
    'session_id',session_id,'request_id',miss_request
  ));
  assert not (result_value->>'trophy_awarded')::boolean and result_value->'trophy'='null'::jsonb,
    format('A 5-of-99 trophy roll should not award a trophy: %s',result_value);
  select count(*) into owned_trophy_count from public.bf_player_trophies where user_id=u;
  assert owned_trophy_count=1,'A failed five-percent roll must not add a trophy';
  assert has_function_privilege('authenticated','public.bf_care_playpen_ball_catch(jsonb)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_care_playpen_ball_receipts','SELECT');
  raise notice 'PASS: ball play grants capped XP, has a 5%% unique standard trophy find, and is rate-limited and retry-safe.';
end
$test$;

rollback;
