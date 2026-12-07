\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;
end $$;
do $test$
declare
  admin_id uuid:=gen_random_uuid();
  player_id uuid:=gen_random_uuid();
  request_id uuid:=gen_random_uuid();
  payload jsonb;
  result jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (admin_id,'resource-removal-admin@game.test','{"username":"RemovalAdmin"}'),
    (player_id,'resource-removal-player@game.test','{"username":"RemovalPlayer"}');
  perform public.bf_admin_grant(admin_id);
  insert into public.bf_wallets(user_id,balance) values(player_id,500);
  insert into public.bf_care_wallets(user_id,food,fusion_cells) values(player_id,20,8);

  perform set_config('request.jwt.claim.sub',player_id::text,true);
  begin
    perform public.bf_admin_player_adjust('remove_resources',jsonb_build_object(
      'target_id',player_id,'request_id',gen_random_uuid(),'reason','Test unauthorized removal','coins',1
    ));
    raise exception 'Non-admin resource removal accepted';
  exception when raise_exception then
    assert sqlerrm='Administrator access required';
  end;

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  payload:=jsonb_build_object(
    'target_id',player_id,'request_id',request_id,'reason','Correct duplicate reward',
    'coins',125,'food',4,'fusion_cells',3
  );
  result:=public.bf_admin_player_adjust('remove_resources',payload);
  assert not(result->>'already_applied')::boolean;
  assert (result->'player'->>'coins')::integer=375;
  assert (result->'player'->>'food')::integer=16;
  assert (result->'player'->>'fusion_cells')::integer=5;
  assert (result->'adjustment'->'before'->>'coins')::integer=500;
  assert (result->'adjustment'->'after'->>'coins')::integer=375;
  assert (select amount=-125 and kind='admin' from public.bf_coin_events
    where user_id=player_id and event_key='admin-remove:'||admin_id||':'||request_id);

  result:=public.bf_admin_player_adjust('remove_resources',payload);
  assert (result->>'already_applied')::boolean;
  assert (result->'player'->>'coins')::integer=375;
  assert (select count(*)=1 from public.bf_admin_adjustments
    where actor_id=admin_id and target_id=player_id and action='remove_resources');
  assert (select count(*)=1 from public.bf_coin_events
    where user_id=player_id and event_key='admin-remove:'||admin_id||':'||request_id);

  begin
    perform public.bf_admin_player_adjust('remove_resources',payload||jsonb_build_object(
      'request_id',gen_random_uuid(),'coins',376
    ));
    raise exception 'Removal larger than the balance accepted';
  exception when raise_exception then
    assert sqlerrm='Cannot remove more than the player''s available balance';
  end;
  begin
    perform public.bf_admin_player_adjust('remove_resources',payload||jsonb_build_object(
      'request_id',gen_random_uuid(),'coins',-1
    ));
    raise exception 'Negative removal quantity accepted';
  exception when raise_exception then
    assert sqlerrm='Resource removals must be whole nonnegative numbers';
  end;
  begin
    perform public.bf_admin_player_adjust('remove_resources',payload||jsonb_build_object(
      'request_id',gen_random_uuid(),'coins',0,'food',0,'fusion_cells',0
    ));
    raise exception 'Empty removal accepted';
  exception when raise_exception then
    assert sqlerrm='Remove at least one resource';
  end;
  assert (select balance=375 from public.bf_wallets where user_id=player_id);
  assert (select food=16 and fusion_cells=5 from public.bf_care_wallets where user_id=player_id);
  assert not has_function_privilege('anon','public.bf_admin_player_adjust(text,jsonb)','execute');
  assert not has_table_privilege('authenticated','public.bf_admin_adjustments','insert');
  raise notice 'PASS: admin resource removals are audited, idempotent, nonnegative and admin-only.';
end $test$;
rollback;
