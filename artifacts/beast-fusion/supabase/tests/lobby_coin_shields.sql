begin;
do $test$
declare u uuid:=gen_random_uuid();rid uuid;game_value text;enabled boolean;won boolean;
 balance_before integer;coins_before bigint;version_value integer;state_value jsonb;result_value jsonb;
 snapshots jsonb;seat_value integer;players_value jsonb;
begin
 assert current_database()='beast_fusion_test','Use the disposable test database';
 insert into auth.users(id,email,raw_user_meta_data) values
  (u,'shield-'||u||'@example.test',jsonb_build_object('username','Shield'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 perform public.bf_coin_shield_record(u,'fixture','paid_store',10,'{}');
 assert public.bf_mini_shield_inventory()=10;
 foreach game_value in array array['blackjack','youknow'] loop
  foreach enabled in array array[false,true] loop
   foreach won in array array[false,true] loop
    insert into public.bf_wallets(user_id,balance) values(u,10000)
     on conflict(user_id) do update set balance=10000;
    rid:=public.bf_mini_lobby('create',jsonb_build_object('game',game_value,'capacity',case when game_value='blackjack' then 1 else 4 end,'mode','solo'));
    assert not (select coin_shield_opt_in from public.bf_mini_seats where room_id=rid and user_id=u);
    select balance into balance_before from public.bf_coin_shields where user_id=u;
    if game_value='youknow' then
     perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',rid));
    end if;
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid,'bet',10,'use_coin_shield',enabled));
    assert (select coin_shield_opt_in=enabled from public.bf_mini_seats where room_id=rid and user_id=u);
    assert public.bf_mini_shield_inventory()=balance_before,'Ready must never spend a shield';
    perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
    select seat into seat_value from public.bf_mini_seats where room_id=rid and user_id=u;
    assert seat_value=0;
    players_value:=jsonb_build_array(
     jsonb_build_object('seat',0,'hand',case when won then '[]'::jsonb else '[{"kind":"number","value":9}]'::jsonb end),
     jsonb_build_object('seat',1,'hand',case when won then '[{"kind":"number","value":9}]'::jsonb else '[]'::jsonb end),
     jsonb_build_object('seat',2,'hand','[{"kind":"number","value":1}]'::jsonb),
     jsonb_build_object('seat',3,'hand','[{"kind":"number","value":5}]'::jsonb));
    state_value:=jsonb_build_object('game',game_value,'status','completed','players',players_value,
     'results',jsonb_build_array(
      jsonb_build_object('seat',0,'outcome',case when won then 'win' else 'loss' end,'bet',10,'coins',0),
      jsonb_build_object('seat',1,'outcome',case when won then 'loss' else 'win' end,'bet',10,'coins',0),
      jsonb_build_object('seat',2,'outcome','loss','bet',10,'coins',0),
      jsonb_build_object('seat',3,'outcome','loss','bet',10,'coins',0)));
    if game_value='blackjack' then
     state_value:=jsonb_set(state_value,'{results}',jsonb_build_array(state_value#>'{results,0}'));
    end if;
     if game_value='youknow' and enabled and not won then
      update public.bf_wallets set balance=0 where user_id=u;
     end if;
    -- The same commit settles authoritative online games and replayed offline games.
    select version into version_value from public.bf_mini_rooms where id=rid;
    assert public.bf_mini_commit(rid,version_value,state_value,null,null);
    select x into result_value from public.bf_mini_rooms r,jsonb_array_elements(r.state->'results') x
     where r.id=rid and (x->>'seat')::integer=0;
    assert coalesce((result_value->>'coin_shield_used')::boolean,false)=(enabled and not won),
     'Protection requires explicit consent and a loss';
    assert public.bf_mini_shield_inventory()=balance_before-case when enabled and not won then 1 else 0 end;
    assert not public.bf_mini_commit(rid,version_value,state_value,null,null),'Repeated settlement is harmless';
    assert public.bf_mini_shield_inventory()=balance_before-case when enabled and not won then 1 else 0 end;
    if enabled and not won then
      if game_value='youknow' then
       assert (result_value->>'coins_protected')::integer=0,
        'An opted-in YouKnow loss consumes the shield even when the wallet floor leaves no coins to protect.';
       assert (result_value->>'coins')::integer=0;
      else
       assert (result_value->>'coins_protected')::integer>0;
       assert (result_value->>'coins')::integer=10;
      end if;
    end if;
    update public.bf_mini_seats set ready=false where room_id=rid and user_id=u;
    assert not (select coin_shield_opt_in from public.bf_mini_seats where room_id=rid and user_id=u),
     'Reset readiness clears consent';
   end loop;
  end loop;
 end loop;
 update public.bf_coin_shields set balance=0 where user_id=u;
 rid:=public.bf_mini_lobby('create','{"game":"blackjack","capacity":4,"mode":"solo"}');
 select balance into coins_before from public.bf_wallets where user_id=u;
 begin
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid,'bet',10,'use_coin_shield',true));
  raise exception 'Expected unavailable shield rejection';
 exception when raise_exception then
  if sqlerrm<>'You do not have a Coin Shield available' then raise;end if;
 end;
 assert (select balance=coins_before from public.bf_wallets where user_id=u),'Failed opt-in cannot charge a bet';
 assert not (select ready from public.bf_mini_seats where room_id=rid and user_id=u);
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid,'bet',10));
 assert not (select coin_shield_opt_in from public.bf_mini_seats where room_id=rid and user_id=u),
  'Old clients and omitted preferences default off';
 assert has_function_privilege('authenticated','public.bf_mini_shield_inventory()','execute');
 assert not has_function_privilege('anon','public.bf_mini_shield_inventory()','execute');
 assert not has_function_privilege('authenticated','public.bf_mini_lobby_before_shield_opt_in(text,jsonb)','execute');
 raise notice 'PASS both games: explicit opt-in, no ready-time spending, shield use on every opted-in loss even when zero coins are protected, wins preserve shields, once-only settlement, readiness reset, empty inventory rollback and default-off legacy clients.';
end $test$;
rollback;
