\set ON_ERROR_STOP on
begin;
do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  req uuid;
  r jsonb;
  source_text text;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(u,u::text||'@care-batch.test',jsonb_build_object('username','CareBatchQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c
    from public.cards
    where owner_id=u and copies>0 and category='Animal'
    order by id limit 1;
  assert c is not null;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

  -- A legacy claim-all request is bounded so it cannot hold locks while an
  -- arbitrary backlog of level rewards is settled in one transaction.
  update public.bf_companions
  set level=1,xp=7280,last_tick=clock_timestamp()
  where card_id=c and user_id=u;
  req:=gen_random_uuid();
  r:=public.bf_care_claim_levels('claim_level',jsonb_build_object(
    'level',1,'claim_all',true,'request_id',req
  ));
  assert (r#>>'{event,levels_claimed}')::integer=5;
  assert jsonb_array_length(r#>'{event,level_rewards}')=5;
  assert (r#>>'{event,more_levels_ready}')::boolean;
  assert (r#>>'{state,progress,level}')::bigint=6;

  -- Safe-update protection no longer blocks a snapshot refresh. The complete
  -- current standings are rewritten and stay within the public top 100.
  update public.bf_care_pet_leaderboard_state
  set refreshed_at='epoch'
  where singleton=true;
  assert public.bf_care_pet_leaderboard_refresh();
  assert (select count(*)<=100 from public.bf_care_pet_leaderboard_snapshot);
  assert (select level=6 from public.bf_care_pet_leaderboard_snapshot where user_id=u);
  assert (
    select data_type='bigint'
    from information_schema.columns
    where table_schema='public' and table_name='bf_care_pet_leaderboard_snapshot' and column_name='level'
  );
  assert (
    select data_type='bigint'
    from information_schema.columns
    where table_schema='public' and table_name='bf_care_pet_leaderboard_snapshot' and column_name='xp'
  );

  source_text:=pg_get_functiondef('public.bf_care_claim_levels(text,jsonb)'::regprocedure);
  assert strpos(source_text,'claimed>=5')>0;

  -- The client continues a capped claim with another request. Both batches
  -- must return every reward so the combined popup can show all seven levels.
  req:=gen_random_uuid();
  r:=public.bf_care_claim_levels('claim_level',jsonb_build_object(
    'level',6,'claim_all',true,'request_id',req
  ));
  assert (r#>>'{event,levels_claimed}')::integer=2;
  assert jsonb_array_length(r#>'{event,level_rewards}')=2;
  assert not (r#>>'{event,more_levels_ready}')::boolean;
  assert (r#>>'{state,progress,level}')::bigint=8;

  raise notice 'PASS: capped claim batches return all seven rewards across five- and two-level batches; standings refresh with bigint levels and XP.';
end
$test$;
rollback;
