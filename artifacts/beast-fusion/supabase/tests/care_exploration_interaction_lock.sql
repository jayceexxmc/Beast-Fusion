begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  playpen_session uuid:=gen_random_uuid();
  result_value jsonb;
  action_name text;
  error_text text;
  denied boolean;
  feed_request_id uuid:=gen_random_uuid();
  feed_receipt jsonb;
  food_before integer;
  xp_before bigint;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@care-exploration-lock.test',jsonb_build_object('username','ExploreLock'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  assert c is not null,'The test player needs a starter Animal';
  update public.bf_care_wallets set food=50 where user_id=u;
  update public.bf_companions set hunger=100,injured_until=null,last_clean_at=null where user_id=u and card_id=c;
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  feed_receipt:=public.bf_care_action('feed',jsonb_build_object(
    'card_id',c,'quantity',1,'request_id',feed_request_id
  ));
  update public.bf_companions set hunger=100 where user_id=u and card_id=c;

  result_value:=public.bf_care_playpen_action('start',jsonb_build_object('session_id',playpen_session,'card_id',c));
  assert (result_value->>'session_active')::boolean,'The Playpen session should be active';

  update public.bf_companions set injured_until=clock_timestamp()+interval '1 hour' where user_id=u and card_id=c;
  denied:=false;
  begin
    perform public.bf_care_action('start_explore',jsonb_build_object(
      'card_id',c,'tier','short','request_id',gen_random_uuid()
    ));
  exception when others then
    get stacked diagnostics error_text=message_text;
    denied:=error_text like '%injured%';
  end;
  assert denied,'An injured pet must still be blocked from starting an exploration';

  update public.bf_companions set injured_until=null where user_id=u and card_id=c;
  result_value:=public.bf_care_action('start_explore',jsonb_build_object(
    'card_id',c,'tier','short','request_id',gen_random_uuid()
  ));
  assert result_value#>'{state,exploration}' is not null,'The pet should start the standard exploration';
  select food into food_before from public.bf_care_wallets where user_id=u;
  select xp into xp_before from public.bf_companions where user_id=u and card_id=c;

  result_value:=public.bf_care_action('feed',jsonb_build_object(
    'card_id',c,'quantity',1,'request_id',feed_request_id
  ));
  assert result_value->'event'=feed_receipt->'event',
    'Retrying a feed that succeeded before the trip must replay its saved result';

  foreach action_name in array array['feed','feed_slot','clean','battle'] loop
    denied:=false;
    begin
      perform public.bf_care_action(action_name,jsonb_build_object(
        'card_id',c,'quantity',1,'request_id',gen_random_uuid()
      ));
    exception when others then
      get stacked diagnostics error_text=message_text;
      denied:=error_text like '%away exploring%';
    end;
    assert denied,format('%s must be blocked while this pet is exploring',action_name);
  end loop;

  denied:=false;
  begin
    perform public.bf_care_playpen_ball_catch(jsonb_build_object(
      'session_id',playpen_session,'request_id',gen_random_uuid()
    ));
  exception when others then
    get stacked diagnostics error_text=message_text;
    denied:=error_text like '%away exploring%';
  end;
  assert denied,'A Playpen fetch catch must be blocked while its pet is exploring';
  assert (select food=food_before from public.bf_care_wallets where user_id=u),
    'Blocked feeding must not consume food';
  assert (select xp=xp_before from public.bf_companions where user_id=u and card_id=c),
    'Blocked actions must not award or remove pet XP';
  assert (select exploration is not null from public.bf_care_pet_slots where user_id=u and card_id=c),
    'Rejected interactions must leave the trip active';

  raise notice 'PASS: injury still blocks exploration; an exploring pet cannot be fed, cleaned, sparred, or awarded fetch XP until it returns.';
end
$test$;

rollback;
