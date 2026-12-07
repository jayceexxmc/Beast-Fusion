begin;
do $test$
declare uid uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 i integer;rid uuid;room_code text;v integer;st jsonb;settled jsonb;mode text;expected integer[];capped boolean;
begin
 for i in 1..4 loop
  insert into auth.users(id,email,raw_user_meta_data) values(uid[i],uid[i]||'@payout.game.test',
   jsonb_build_object('username','PayoutQA'||i||left(uid[i]::text,8)));
 end loop;
 st:='{"game":"youknow","players":[{"seat":0,"hand":[]},{"seat":1,"hand":[{"value":"wild"},{"value":"draw4"},{"value":"8"}]},{"seat":2,"hand":[{"value":"7"}]},{"seat":3,"hand":[{"value":"reverse"},{"value":"5"}]}],"results":[{"seat":0,"outcome":"win","coins":999999},{"seat":1,"outcome":"win","coins":999999},{"seat":2,"outcome":"win","coins":999999},{"seat":3,"outcome":"win","coins":999999}]}';
 assert(select (x->>'coins')::int=108 from jsonb_array_elements(public.bf_youknow_results_v3(st,'solo',4))x where x->>'seat'='0');
 assert(select (x->>'coins')::int=52 from jsonb_array_elements(public.bf_youknow_results(st,'teams',4))x where x->>'seat'='0');
 foreach mode in array array['teams','solo','capped'] loop
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  rid:=public.bf_mini_lobby('create',jsonb_build_object('game','youknow','capacity',4,'mode',
   case when mode='solo' then 'solo' else 'teams' end));
  assert(select reward_version=3 from public.bf_mini_rooms where id=rid);
  select code into room_code from public.bf_mini_rooms where id=rid;
  for i in 1..4 loop
   perform set_config('request.jwt.claim.sub',uid[i]::text,true);
   if i>1 then perform public.bf_mini_lobby('join',jsonb_build_object('code',room_code));end if;
   perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
   insert into public.bf_wallets(user_id,balance) values(uid[i],case when mode='capped' then 0 else 2000 end)
    on conflict(user_id) do update set balance=excluded.balance;
  end loop;
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
  select version into v from public.bf_mini_rooms where id=rid;
  assert public.bf_mini_commit(rid,v,st);
  assert not public.bf_mini_commit(rid,v,st);
  expected:=case when mode='solo' then array[108,-88,35,-15] when mode='capped' then array[143,0,143,0] else array[143,-88,143,-15] end;
  select state into settled from public.bf_mini_rooms where id=rid;
  for i in 1..4 loop
   assert(select amount=expected[i] from public.bf_coin_events where user_id=uid[i] and event_key='mini-result:'||rid);
   assert(select (x->>'coins')::int=expected[i] from jsonb_array_elements(settled->'results')x where (x->>'seat')::int=i-1);
  end loop;
  assert(select count(*)=4 from public.bf_coin_events where event_key='mini-result:'||rid);
  assert(select count(*)=4 from public.bf_mini_xp_rewards where room_id=rid);
  if mode<>'solo' then
   assert(select (x->>'base_win_coins')::int=40 and (x->>'hand_value_coins')::int=103
    from jsonb_array_elements(settled->'results')x where x->>'seat'='0');
  end if;
 end loop;
 assert not has_function_privilege('authenticated','public.bf_youknow_results_v3(jsonb,text,integer)','execute');
 assert not has_function_privilege('authenticated','public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)','execute');
 raise notice 'PASS: YouKnow 88+15+40=143 per winning teammate; solo 88+20=108; authoritative payout overrides forged results, ignores capped losses for winner profit, and settles coins/XP once; older rules preserved.';
end $test$;
rollback;
