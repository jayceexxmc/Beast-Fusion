begin;
do $test$
declare u uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 decks uuid[]:='{}';rid uuid;other uuid;private_id uuid;s jsonb;j jsonb;failed boolean;g text;m text;cap int;i int;d uuid;keys text;
begin
 for i in 1..4 loop
  insert into auth.users(id,email,raw_user_meta_data) values(u[i],u[i]||'@lobby.qa.test',jsonb_build_object('username','LobbyQA'||left(u[i]::text,8)));
  perform public.bf_credit_coins(u[i],'lobby-qa','admin',1000,'{}');
  insert into public.cards(owner_id,name,element,power,category,description)
   select u[i],'Lobby QA '||n,'Air',n%11,'Animal','Temporary test' from generate_series(1,12)n;
  insert into public.decks(owner_id,name,card_ids) values(u[i],'Lobby QA',array(select id from public.cards where owner_id=u[i] and name like 'Lobby QA %' order by name)) returning id into d;
  decks:=array_append(decks,d);
 end loop;
 foreach g in array array['youknow','blackjack'] loop
  foreach cap in array array[2,4] loop
   perform set_config('request.jwt.claim.sub',u[1]::text,true);
   rid:=public.bf_mini_lobby('quick_match',jsonb_build_object('game',g,'capacity',cap,'bet',20));
   assert public.bf_mini_lobby('quick_match',jsonb_build_object('game',g,'capacity',cap,'bet',20))=rid;
   assert(select count(*)=1 from public.bf_mini_seats where room_id=rid);
   assert(select balance=1000 from public.bf_wallets where user_id=u[1]); -- No pre-start wager.
   select code into keys from public.bf_mini_rooms where id=rid;
   perform set_config('request.jwt.claim.sub',u[2]::text,true);
   failed:=false;begin perform public.bf_mini_lobby('join',jsonb_build_object('code',keys));exception when others then failed:=true;end;assert failed;
   perform set_config('request.jwt.claim.sub',u[1]::text,true);
   j:=public.bf_public_lobbies(g);
   assert exists(select 1 from jsonb_array_elements(j)x where x->>'id'=rid::text and (x->>'open_seats')::int=cap-1);
   for i in 2..cap loop
    perform set_config('request.jwt.claim.sub',u[i]::text,true);
    other:=public.bf_mini_lobby('quick_match',jsonb_build_object('game',g,'capacity',cap,'bet',20));
    assert other=rid;
   end loop;
   assert public.bf_mini_pending() @> to_jsonb(array[rid]);
   assert public.bf_mini_quick_start(rid,false);
   assert(select status='preparing' from public.bf_mini_rooms where id=rid);
   assert(select count(*)=cap from public.bf_mini_seats where room_id=rid and not is_bot and ready);
   assert not public.bf_mini_quick_start(rid,true);
   if g='blackjack' then
    assert(select balance=980 from public.bf_wallets where user_id=u[1]);
    update public.bf_wallets set balance=1000 where user_id=any(u);
   end if;
   delete from public.bf_mini_rooms where id=rid;
  end loop;
 end loop;
 -- Team queues never match solo queues, or incompatible capacities/games.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":4,"mode":"teams"}');
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 other:=public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":4,"mode":"solo"}');
 assert rid<>other;
 perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',other));
 other:=public.bf_mini_lobby('quick_match','{"game":"blackjack","capacity":4}');
 assert rid<>other;perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',other));
 other:=public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":4,"mode":"teams"}');assert other=rid;
 perform set_config('request.jwt.claim.sub',u[3]::text,true);
 other:=public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":4,"mode":"teams"}');assert other=rid;
 perform set_config('request.jwt.claim.sub',u[4]::text,true);
 other:=public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":4,"mode":"teams"}');assert other=rid;
 assert public.bf_mini_quick_start(rid,false);
 delete from public.bf_mini_rooms where id in(rid,other);
 -- Timeout and manual start fill empty seats with real, labelled bot participants.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('quick_match','{"game":"youknow","capacity":4}');
 assert not public.bf_mini_quick_start(rid,false);
 update public.bf_mini_rooms set fill_at=clock_timestamp()-interval '1 second' where id=rid;
 assert public.bf_mini_quick_start(rid,false);
 assert(select count(*)=3 from public.bf_mini_seats where room_id=rid and is_bot and user_id is null);
 delete from public.bf_mini_rooms where id=rid;
 rid:=public.bf_mini_lobby('quick_match','{"game":"blackjack","capacity":2,"bet":20}');
 other:=public.bf_mini_lobby('start_with_bots',jsonb_build_object('room_id',rid));assert other=rid;
 assert(select status='preparing' from public.bf_mini_rooms where id=rid);
 delete from public.bf_mini_rooms where id=rid;
 update public.bf_wallets set balance=1000 where user_id=any(u);
 -- Public tables are discoverable and ID-joinable, unlike private tables.
 rid:=public.bf_mini_lobby('create_public','{"game":"youknow","capacity":2}');
 private_id:=gen_random_uuid(); -- Replaced below after leaving the public lobby.
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 other:=public.bf_mini_lobby('join_public',jsonb_build_object('room_id',rid));assert other=rid;
 perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',rid));
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',rid));
 private_id:=public.bf_mini_lobby('create','{"game":"youknow","capacity":2}');
 assert not exists(select 1 from jsonb_array_elements(public.bf_public_lobbies())x where x->>'id'=private_id::text);
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 failed:=false;begin perform public.bf_mini_lobby('join_public',jsonb_build_object('room_id',private_id));exception when others then failed:=true;end;assert failed;
 select code into keys from public.bf_mini_rooms where id=private_id;
 other:=public.bf_mini_lobby('join',jsonb_build_object('code',keys));assert other=private_id;
 delete from public.bf_mini_rooms where id in(private_id,rid);
 -- Changed wallet during search cannot stall a queue or charge an invalid bet.
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 rid:=public.bf_mini_lobby('quick_match','{"game":"blackjack","capacity":2,"bet":100}');
 update public.bf_wallets set balance=0 where user_id=u[1];
 update public.bf_mini_rooms set fill_at=clock_timestamp()-interval '1 second' where id=rid;
 assert not public.bf_mini_quick_start(rid,false);
 assert(select status='closed' from public.bf_mini_rooms where id=rid);
 update public.bf_wallets set balance=1000 where user_id=u[1];
 -- Arena uses the current authoritative engine and validates owned decks.
 foreach m in array array['1v1','2v2','battle-royale'] loop
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  s:=public.bf_online_action('quick_match',jsonb_build_object('mode',m,'deck_id',decks[1],'wait_seconds',60));
  rid:=(s->'room'->>'id')::uuid;cap:=public.bf_capacity(m);
  for i in 2..cap loop
   perform set_config('request.jwt.claim.sub',u[i]::text,true);
   s:=public.bf_online_action('quick_match',jsonb_build_object('mode',m,'deck_id',decks[i]));
   assert(s->'room'->>'id')::uuid=rid;
  end loop;
  assert(select status='active' from public.bf_rooms where id=rid);
  assert(select count(*)=cap from public.bf_seats where room_id=rid and not is_bot);
  delete from public.bf_activity where room_id=rid;
  delete from public.bf_queue where room_id=rid;
  update public.bf_rooms set status='closed' where id=rid;
 end loop;
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 s:=public.bf_online_action('create_public_room',jsonb_build_object('mode','1v1','deck_id',decks[1],'auto_fill',false));
 rid:=(s->'room'->>'id')::uuid;assert s->'room'->>'kind'='public';
 assert exists(select 1 from jsonb_array_elements(public.bf_public_lobbies('arena'))x where x->>'id'=rid::text);
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 failed:=false;begin perform public.bf_online_action('join_public',jsonb_build_object('room_id',rid,'deck_id',decks[1]));exception when others then failed:=true;end;assert failed;
 s:=public.bf_online_action('join_public',jsonb_build_object('room_id',rid,'deck_id',decks[2]));assert(s->'room'->>'id')::uuid=rid;
 perform set_config('request.jwt.claim.sub',u[3]::text,true);
 failed:=false;begin perform public.bf_online_action('join_public',jsonb_build_object('room_id',rid,'deck_id',decks[3]));exception when others then failed:=true;end;assert failed;
 delete from public.bf_activity where room_id=rid;
 delete from public.bf_queue where room_id=rid;
 update public.bf_rooms set status='closed' where id=rid;
 perform set_config('request.jwt.claim.sub',u[1]::text,true);
 s:=public.bf_online_action('create_room',jsonb_build_object('mode','1v1','deck_id',decks[1],'auto_fill',false));
 private_id:=(s->'room'->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',u[2]::text,true);
 failed:=false;begin perform public.bf_online_action('join_public',jsonb_build_object('room_id',private_id,'deck_id',decks[2]));exception when others then failed:=true;end;assert failed;
 assert not exists(select 1 from jsonb_array_elements(public.bf_public_lobbies())x where x ? 'code' or x ? 'invite_token' or x ? 'state' or x ? 'deck');
 assert not has_function_privilege('authenticated','public.bf_mini_quick_start(uuid,boolean)','EXECUTE');
 assert not has_function_privilege('authenticated','public.bf_mini_lobby_core(text,jsonb)','EXECUTE');
 assert not has_function_privilege('anon','public.bf_public_lobbies(text)','EXECUTE');
 raise notice 'PASS: shared queues all arena modes and both minigames, capacities/team separation, public ID joins, private isolation, decks, duplicates, bots, timeouts and wager safety.';
end $test$;
rollback;
