begin;
do $test$
declare uid uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  multipliers integer[]:=array[5,10,1,1];i integer;rid uuid;room_code text;v integer;st jsonb;
 settled jsonb;mode text;expected integer[];xp_expected integer;
begin
 for i in 1..4 loop
  insert into auth.users(id,email,raw_user_meta_data) values(uid[i],uid[i]||'@stakes.game.test',
   jsonb_build_object('username','StakesQA'||i||left(uid[i]::text,8)));
   insert into public.bf_wallets(user_id,balance) values(uid[i],2000)
    on conflict(user_id) do update set balance=excluded.balance;
 end loop;
 st:='{"game":"youknow","players":[{"seat":0,"hand":[]},{"seat":1,"hand":[{"value":"wild"},{"value":"draw4"},{"value":"8"}]},{"seat":2,"hand":[{"value":"7"}]},{"seat":3,"hand":[{"value":"reverse"},{"value":"5"}]}],"results":[{"seat":0,"outcome":"win","coins":999999,"coin_multiplier":99},{"seat":1,"outcome":"win","coins":999999},{"seat":2,"outcome":"win","coins":999999},{"seat":3,"outcome":"win","coins":999999}]}';
 foreach mode in array array['solo','teams','capped'] loop
   update public.bf_wallets set balance=2000 where user_id=any(uid);
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  rid:=public.bf_mini_lobby('create',jsonb_build_object('game','youknow','capacity',4,'mode',
    case when mode='solo' then 'solo' else 'teams' end,'coin_multiplier',5));
  select code into room_code from public.bf_mini_rooms where id=rid;
  for i in 1..4 loop
   perform set_config('request.jwt.claim.sub',uid[i]::text,true);
   if i>1 then perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code,'coin_multiplier',multipliers[i]));end if;
   assert(select coin_multiplier=multipliers[i] from public.bf_mini_seats where room_id=rid and user_id=uid[i]);
    if multipliers[i]=10 then
     update public.bf_wallets set balance=499 where user_id=uid[i];
     begin
      perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',10));
      raise exception '10x stakes accepted below the balance threshold';
     exception when raise_exception then assert sqlerrm='Higher-stakes YouKnow options require at least 500 coins in your account';end;
     update public.bf_wallets set balance=2000 where user_id=uid[i];
    end if;
   begin
    perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',16));
    raise exception 'Invalid stakes accepted';
     exception when raise_exception then assert sqlerrm='Choose 1x, 2x, 5x or 10x coin stakes';end;
    begin
     perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',4));
     raise exception 'Legacy 4x stakes accepted for a new selection';
    exception when raise_exception then assert sqlerrm='Choose 1x, 2x, 5x or 10x coin stakes';end;
    begin
     perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',8));
     raise exception 'Legacy 8x stakes accepted for a new selection';
    exception when raise_exception then assert sqlerrm='Choose 1x, 2x, 5x or 10x coin stakes';end;
   perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
   begin
    perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',2));
    raise exception 'Ready stakes changed';
   exception when raise_exception then assert sqlerrm like 'Coin stakes are locked%';end;
  end loop;
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
   if mode='capped' then update public.bf_wallets set balance=50 where user_id=any(uid);end if;
  select version into v from public.bf_mini_rooms where id=rid;
  begin
     perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',10));
   raise exception 'Active stakes changed';
  exception when raise_exception then assert sqlerrm like 'Coin stakes are locked%';end;
  assert public.bf_mini_commit(rid,v,st);
  assert not public.bf_mini_commit(rid,v,st);
   expected:=case when mode='solo' then array[540,-880,35,-15] when mode='capped' then array[715,-50,143,-15] else array[715,-880,143,-15] end;
  select state into settled from public.bf_mini_rooms where id=rid;
  for i in 1..4 loop
   assert(select amount=expected[i] and (details->>'coin_multiplier')::int=multipliers[i] from public.bf_coin_events where user_id=uid[i] and event_key='mini-result:'||rid);
   assert(select (x->>'coins')::int=expected[i] and (x->>'coin_multiplier')::int=multipliers[i]
    from jsonb_array_elements(settled->'results')x where (x->>'seat')::int=i-1);
   xp_expected:=case when expected[i]>0 then 100 else 40 end;
   assert(select xp=xp_expected from public.bf_mini_xp_rewards where room_id=rid and user_id=uid[i]);
   assert(select balance>=0 from public.bf_wallets where user_id=uid[i]);
  end loop;
  assert(select count(*)=4 from public.bf_coin_events where event_key='mini-result:'||rid);
 end loop;
  -- Exercise public room creation/join without relying on the retired Quick Match flow.
  update public.bf_wallets set balance=2000 where user_id=any(uid);
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  rid:=public.bf_mini_lobby('create_public',jsonb_build_object('game','youknow','capacity',4,'coin_multiplier',5));
  select code into room_code from public.bf_mini_rooms where id=rid;
  perform set_config('request.jwt.claim.sub',uid[2]::text,true);
  perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code,'coin_multiplier',10));
  assert(select count(*)=2 and bool_and(coin_multiplier in (5,10))
    from public.bf_mini_seats where room_id=rid and not is_bot);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
 begin
    perform public.bf_mini_lobby('set_stakes',jsonb_build_object('room_id',rid,'coin_multiplier',5));
   raise exception 'Ready public-room stakes changed';
 exception when raise_exception then assert sqlerrm like 'Coin stakes are locked%';end;
  assert(select count(*)=0 from public.bf_mini_seats where room_id=rid and is_bot);
 assert not has_function_privilege('authenticated','public.bf_mini_lobby_before_stakes(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','public.bf_mini_seats','update');
 assert not has_function_privilege('authenticated','public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)','execute');
  raise notice 'PASS: mixed 5x/10x/1x stakes, independent solo and team payouts, capped losses, locked and invalid choices, forged result rejection, normal XP, and once-only settlement.';
end $test$;
rollback;
