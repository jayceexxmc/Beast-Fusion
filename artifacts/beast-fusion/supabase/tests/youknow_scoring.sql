begin;
insert into auth.users(id,email,raw_user_meta_data)
select ('a2000000-0000-0000-0000-00000000000'||i)::uuid,'youknow'||i||'@game.test',
 jsonb_build_object('username','YouKnowScoring'||i) from generate_series(1,4) i;
do $test$
declare uid uuid[]:=array['a2000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002',
 'a2000000-0000-0000-0000-000000000003','a2000000-0000-0000-0000-000000000004']::uuid[];
 rid uuid;code text;mode text;loaded jsonb;st jsonb;v integer;i integer;expected integer[];rows integer;
begin
 assert public.bf_youknow_card_coins('{"value":"wild"}')=40;
 assert public.bf_youknow_card_coins('{"value":"draw4"}')=40;
 assert public.bf_youknow_card_coins('{"value":"draw2"}')=20;
 assert public.bf_youknow_card_coins('{"value":"reverse"}')=10;
 assert public.bf_youknow_card_coins('{"value":"skip"}')=10;
 for i in 0..9 loop assert public.bf_youknow_card_coins(jsonb_build_object('value',i::text))=i;end loop;
 assert not has_function_privilege('authenticated','public.bf_youknow_results(jsonb,text,integer)','execute');
 perform set_config('request.jwt.claim.sub',uid[1]::text,true);
 begin perform public.bf_mini_lobby('create','{"game":"war","capacity":4,"mode":"teams"}');raise exception 'Invalid teams allowed';
 exception when raise_exception then assert sqlerrm='2v2 requires four YouKnow seats';end;
 begin perform public.bf_mini_lobby('create','{"game":"youknow","capacity":2,"mode":"teams"}');raise exception 'Two-seat team allowed';
 exception when raise_exception then assert sqlerrm='2v2 requires four YouKnow seats';end;
 foreach mode in array array['solo','teams','forfeit'] loop
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  rid:=public.bf_mini_lobby('create',jsonb_build_object('game','youknow','capacity',4,'mode',case when mode='teams' then 'teams' else 'solo' end));
  select r.code into code from public.bf_mini_rooms r where id=rid;
  for i in 1..4 loop
   perform set_config('request.jwt.claim.sub',uid[i]::text,true);
   if i>1 then perform public.bf_mini_lobby('join',jsonb_build_object('code',code));end if;
   perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
   insert into public.bf_wallets(user_id,balance) values(uid[i],100) on conflict(user_id) do update set balance=100;
  end loop;
  loaded:=public.bf_mini_load(rid,uid[4]);
  assert jsonb_array_length(loaded->'seats')=4;
  assert (loaded->'seats'->0->>'level')::integer=(select level from public.profiles where id=uid[1]);
  if mode='teams' then
   assert (loaded->'seats'->0->>'team')::integer=0 and (loaded->'seats'->2->>'team')::integer=0;
   assert (loaded->'seats'->1->>'team')::integer=1 and (loaded->'seats'->3->>'team')::integer=1;
  end if;
  perform set_config('request.jwt.claim.sub',uid[1]::text,true);
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
  if mode='forfeit' then
   perform set_config('request.jwt.claim.sub',uid[4]::text,true);
   perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',rid));
   update public.bf_wallets set balance=7 where user_id=uid[4];
  end if;
  select r.version into v from public.bf_mini_rooms r where id=rid;
  st:='{"game":"youknow","players":[{"seat":0,"hand":[]},{"seat":1,"hand":[{"value":"2"}]},{"seat":2,"hand":[{"value":"wild"}]},{"seat":3,"hand":[{"value":"draw2"},{"value":"reverse"}]}],"results":[{"seat":0,"outcome":"win","coins":1000000000},{"seat":1,"outcome":"win","coins":1000000000},{"seat":2,"outcome":"win","coins":1000000000},{"seat":3,"outcome":"win","coins":1000000000}]}';
  assert public.bf_mini_commit(rid,v,st);
  assert not public.bf_mini_commit(rid,v,st);
  expected:=case when mode='teams' then array[16,-2,16,-30] when mode='forfeit' then array[40,30,-40,-7] else array[40,30,-40,-30] end;
  loaded:=public.bf_mini_load(rid,uid[1]);
  assert loaded->'room'->>'status'='completed';
  for i in 1..4 loop
   assert(select amount=expected[i] from public.bf_coin_events where user_id=uid[i] and event_key='mini-result:'||rid);
   assert(select (x->>'coins')::integer=expected[i] from jsonb_array_elements(loaded->'room'->'state'->'results') x where (x->>'seat')::integer=i-1);
   assert(select balance>=0 from public.bf_wallets where user_id=uid[i]);
  end loop;
  assert(select count(*)=4 from public.bf_coin_events where event_key='mini-result:'||rid);
  assert(select count(*)=case when mode='forfeit' then 3 else 4 end from public.bf_mini_xp_rewards where room_id=rid);
  if mode='forfeit' then assert(select balance=0 from public.bf_wallets where user_id=uid[4]);end if;
  if mode='teams' then
   assert(select count(*)=2 from public.bf_mini_xp_rewards where room_id=rid and outcome='win');
   assert(select (x->>'place')::integer=2 from jsonb_array_elements(loaded->'room'->'state'->'results') x where (x->>'seat')::integer=2);
  end if;
 end loop;
 -- Zero-value and tied hands still give both winners a positive result, with first higher.
 st:='{"players":[{"seat":0,"hand":[]},{"seat":1,"hand":[{"value":"0"}]},{"seat":2,"hand":[{"value":"0"}]},{"seat":3,"hand":[{"value":"0"}]}]}';
 loaded:=public.bf_youknow_results(st,'solo',4);
 assert loaded->0->>'coins'='2' and loaded->1->>'coins'='1';
 assert loaded->1->>'seat'='1' and loaded->2->>'seat'='2';
 -- Both top places win in a two-player table, too.
 st:='{"players":[{"seat":0,"hand":[]},{"seat":1,"hand":[{"value":"wild"}]}]}';
 loaded:=public.bf_youknow_results(st,'solo',2);
 assert loaded->0->>'coins'='40' and loaded->1->>'coins'='1';
 raise notice 'PASS: YouKnow values, first-empty ranking, positive top two, exact team splits, real levels, untrusted payouts ignored, once-only signed settlement, capped/forfeited losses and XP.';
end $test$;
rollback;
