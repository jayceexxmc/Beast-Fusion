\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if; end $$;
do $test$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();room uuid;game text;outcome text;
 version integer;before_xp integer;earned integer;state jsonb;loaded jsonb;denied boolean;code text;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
 (u,'mini-xp@game.test','{"username":"MiniXpRanger"}'),(v,'mini-xp-other@game.test','{"username":"OtherMiniXpRanger"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_credit_coins(u,'xp-fixture','care',1000,'{}');
 foreach game in array array['war','youknow','blackjack'] loop
  foreach outcome in array array['win','loss','draw'] loop
   room:=public.bf_mini_lobby('create',jsonb_build_object('game',game,'capacity',2));
   perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room));
   perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',room));
   perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room));
   select total_xp into before_xp from public.profiles where id=u;
   select r.version into version from public.bf_mini_rooms r where id=room;
   state:=jsonb_build_object('game',game,'results',jsonb_build_array(
     jsonb_build_object('seat',0,'outcome',outcome),
     jsonb_build_object('seat',1,'outcome',case outcome when 'win' then 'loss' when 'loss' then 'win' else 'draw' end)));
   assert public.bf_mini_commit(room,version,state);
   earned:=case when game='blackjack' then 0 when outcome='win' then 100 when outcome='loss' then 40 else 70 end;
   assert(select total_xp=before_xp+earned and level=public.level_for_xp(before_xp+earned) from public.profiles where id=u);
   assert not public.bf_mini_commit(room,version,state);
   update public.bf_mini_rooms set status='completed',updated_at=clock_timestamp() where id=room;
   assert(select total_xp=before_xp+earned from public.profiles where id=u);
   loaded:=public.bf_mini_load(room,u);
   assert jsonb_array_length(loaded->'xp_rewards')=case when earned=0 then 0 else 1 end;
   if earned>0 then assert(loaded->'xp_rewards'->0->>'xp')::integer=earned; end if;
   assert not exists(select 1 from public.bf_mini_xp_rewards where room_id=room and seat=1);
  end loop;
 end loop;
 assert(select total_xp=420 and level=3 and matches_played=0 and wins=0 and losses=0 from public.profiles where id=u);
 assert(select count(*)=2 from public.bf_coin_events where user_id=u and kind='level');
 -- A voluntary departure forfeits XP; transient bot takeover retains eligibility.
 foreach outcome in array array['forfeit','disconnect'] loop
  room:=public.bf_mini_lobby('create','{"game":"war","capacity":2}');
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room));
  perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',room));
  perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room));
  if outcome='forfeit' then perform public.bf_mini_lobby('leave',jsonb_build_object('room_id',room));
  else update public.bf_mini_seats set control_bot=true,last_seen_at=clock_timestamp()-interval '1 hour' where room_id=room and user_id=u; end if;
  select total_xp into before_xp from public.profiles where id=u;
  select r.version into version from public.bf_mini_rooms r where id=room;
  state:='{"game":"war","results":[{"seat":0,"outcome":"win"},{"seat":1,"outcome":"loss"}]}';
  assert public.bf_mini_commit(room,version,state);
  earned:=case when outcome='forfeit' then 0 else 100 end;
  assert(select total_xp=before_xp+earned from public.profiles where id=u);
  assert(select count(*)=case when earned=0 then 0 else 1 end from public.bf_mini_xp_rewards where room_id=room);
 end loop;
 -- Four-seat room: both humans rewarded, two genuine bots receive nothing.
 room:=public.bf_mini_lobby('create','{"game":"youknow","capacity":4}');
 select r.code into code from public.bf_mini_rooms r where id=room;
 perform set_config('request.jwt.claim.sub',v::text,true);
 perform public.bf_mini_lobby('join',jsonb_build_object('code',code));
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',room));
 perform public.bf_mini_lobby('fill_bots',jsonb_build_object('room_id',room));
 perform public.bf_mini_lobby('start',jsonb_build_object('room_id',room));
 select r.version into version from public.bf_mini_rooms r where id=room;
 assert public.bf_mini_commit(room,version,'{"game":"youknow","results":[{"seat":0,"outcome":"win"},{"seat":1,"outcome":"loss"},{"seat":2,"outcome":"loss"},{"seat":3,"outcome":"loss"}]}');
 assert(select total_xp=620 from public.profiles where id=u);
 assert(select total_xp=40 from public.profiles where id=v);
 assert(select count(*)=2 from public.bf_mini_xp_rewards where room_id=room);
 assert not has_function_privilege('authenticated','public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)','execute');
 assert not has_table_privilege('authenticated','public.bf_mini_xp_rewards','insert');
 perform set_config('request.jwt.claim.sub',v::text,true);
 raise notice 'PASS: War/YouKnow win/loss/draw XP, Blackjack unchanged, profile levels/level coins, duplicate settlement, bots/forfeits/disconnects and multiplayer humans.';
end $test$;
set local role authenticated;
do $$ begin assert(select count(*)=1 from public.bf_mini_xp_rewards); end $$;
reset role;
rollback;
