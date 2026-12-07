\set ON_ERROR_STOP on
begin;
do $$ begin if current_database()<>'beast_fusion_test' then raise exception 'Disposable DB required';end if;end $$;
do $test$
declare s jsonb;c jsonb;seen jsonb:='[]';i integer;u uuid:=gen_random_uuid();deck uuid;mid uuid;rid uuid;
 chosen jsonb:='[{"biome":"Earth","rank":"Lowest"},{"biome":"Earth","rank":"Lowest"},{"biome":"Earth","rank":"Lowest"},{"biome":"Earth","rank":"Lowest"},{"biome":"Earth","rank":"Lowest"},{"biome":"Earth","rank":"Lowest"}]';
 before_schedule jsonb;remaining interval;solo public.matches;
begin
 -- Distinguish ignored client input without assuming random schedules never repeat.
 chosen:=(select jsonb_agg(value||'{"client_marker":true}'::jsonb) from jsonb_array_elements(chosen));
 for i in 1..100 loop
  s:=public.bf_check_schedule(chosen);
  assert jsonb_array_length(s)=6;
  for c in select value from jsonb_array_elements(s) loop
   assert c->>'biome' in('Air','Water','Earth') and c->>'rank' in('Highest','Lowest');
  end loop;
  seen:=seen||jsonb_build_array(s);
 end loop;
 assert(select count(distinct value)>1 from jsonb_array_elements(seen));
 insert into auth.users(id,email,raw_user_meta_data) values(u,'random-turns@game.test','{"username":"RandomTurnsFixture"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 select (public.save_deck('Random turns',(select array_agg(id) from public.cards where owner_id=u),null)).id into deck;
 solo:=public.start_match('1v1','easy',deck,chosen);mid:=solo.id;
 select m.schedule into s from public.matches m where id=mid;
 assert jsonb_array_length(s)=6 and s<>chosen;
 -- Remove this isolated schedule fixture before testing the online activity guard.
 delete from public.matches where id=mid;
 rid:=(public.bf_online_action('create_room',jsonb_build_object('mode','1v1','deck_id',deck,'auto_fill',false,'schedule',chosen))->'room'->>'id')::uuid;
 -- An isolated stored-lobby marker proves the schedule is regenerated at start.
 before_schedule:=chosen;
 update public.bf_rooms set schedule=before_schedule where id=rid;
 perform public.bf_online_action('fill_bots',jsonb_build_object('room_id',rid));
 perform public.bf_online_action('start',jsonb_build_object('room_id',rid));
 select r.schedule into s from public.bf_rooms r where id=rid;
 assert jsonb_array_length(s)=6 and s<>chosen and s<>before_schedule;
 select id into mid from public.bf_matches where room_id=rid;
 update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=mid;
 perform public.bf_worker_tick();
 select reveal_until-clock_timestamp() into remaining from public.bf_matches where id=mid;
 assert remaining between interval '4.8 seconds' and interval '5 seconds';
 assert(select state='revealing' and turn=1 from public.bf_matches where id=mid);
 perform public.bf_worker_tick();
 assert(select turn=1 from public.bf_matches where id=mid);
 for i in 2..6 loop
  update public.bf_matches set reveal_until=clock_timestamp()-interval '1 second' where id=mid;
  perform public.bf_worker_tick();
  update public.bf_matches set deadline=clock_timestamp()-interval '1 second' where id=mid;
  perform public.bf_worker_tick();
 end loop;
 select reveal_until-clock_timestamp() into remaining from public.bf_matches where id=mid;
 assert remaining between interval '4.8 seconds' and interval '5 seconds';
 assert(select state='completed' and turn=6 from public.bf_matches where id=mid);
 assert(select count(*)=1 from public.bf_rewards where match_id=mid and user_id=u);
 perform public.bf_reward(mid);
 assert(select count(*)=1 from public.bf_rewards where match_id=mid and user_id=u);
 raise notice 'PASS: six independent random turns, ignored client overrides, redraw at match start, five-second reveal and no early advancement.';
end $test$;
rollback;
