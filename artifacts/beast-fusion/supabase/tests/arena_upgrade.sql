-- Run against an isolated database after migration 178. All fixtures roll back.
begin;
do $test$
declare cards jsonb := '[{"seat":0,"element":"Water","power":5,"rarity":"mythical","category":"Animal"},{"seat":1,"element":"Earth","power":8,"rarity":"common","category":"Animal"}]';
begin
  assert public.bf_score_turn(cards,'{"biome":"Water","rank":"Highest"}',1)=array[3,1], 'Casual element + Mythic bonus';
  assert public.bf_score_turn(cards,'{"biome":"Water","rank":"Highest"}',6)=array[6,2], 'Final-turn double';
  assert public.bf_score_turn(cards,'{"biome":"Earth","rank":"Lowest"}',1)=array[2,2], 'Lowest Power and independent element points';
  assert not has_function_privilege('anon','public.bf_admin_arena_music(text,text)','execute'), 'Anonymous music editing forbidden';
  assert (select file_size_limit=20971520 from storage.buckets where id='arena-music'), 'MP3 size limit';
  assert position('6.5 seconds' in pg_get_functiondef('public.bf_resolve(uuid)'::regprocedure))>0, 'Longer server reveal';
end $test$;

insert into auth.users(id,email,raw_user_meta_data)
values('00000000-0000-0000-0000-000000000891','arena-sql@example.test','{"username":"ArenaSqlTest"}');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000891',true);
do $test$
declare mid uuid; result jsonb; first_xp integer;
begin
  insert into public.matches(owner_id,mode,difficulty,status,deck_snapshot,current_turn,scores)
  values(auth.uid(),'battle-royale','normal','completed','{}',6,array[8,12,4,2]) returning id into mid;
  result := public.finish_match(mid);
  assert result->>'outcome'='win', 'Second place must win';
  assert (result->>'xp')::int=120, 'Second place win XP';
  select total_xp into first_xp from public.profiles where id=auth.uid();
  perform public.finish_match(mid);
  assert (select total_xp from public.profiles where id=auth.uid())=first_xp, 'No repeat XP';
  insert into public.matches(owner_id,mode,difficulty,status,deck_snapshot,current_turn,scores)
  values(auth.uid(),'battle-royale','normal','completed','{}',6,array[4,12,8,2]) returning id into mid;
  assert public.finish_match(mid)->>'outcome'='loss', 'Third place remains loss';
  begin
    perform public.bf_admin_arena_music(null,null);
    raise exception 'Unexpected admin permission';
  exception when raise_exception then
    if sqlerrm not like '%Admin access required%' then raise; end if;
  end;
end $test$;
-- Four real-player seats: both first and second receive a win, only once.
insert into auth.users(id,email,raw_user_meta_data) values
('00000000-0000-0000-0000-000000000892','arena-sql2@example.test','{"username":"ArenaSqlTwo"}'),
('00000000-0000-0000-0000-000000000893','arena-sql3@example.test','{"username":"ArenaSqlThree"}'),
('00000000-0000-0000-0000-000000000894','arena-sql4@example.test','{"username":"ArenaSqlFour"}');
do $test$
declare room uuid; mid uuid; i integer; u uuid; fixture_deck jsonb; prior_xp integer;
begin
  select jsonb_agg('{}'::jsonb) into fixture_deck from generate_series(1,12);
  insert into public.bf_rooms(kind,mode,host_id,difficulty,wait_seconds,turn_seconds,grace_seconds,schedule,fill_at)
  values('private','battle-royale',auth.uid(),'normal',10,30,30,'[]',now()) returning id into room;
  for i in 0..3 loop
    u:=('00000000-0000-0000-0000-00000000089'||(i+1))::uuid;
    insert into public.bf_seats(room_id,seat,user_id,username,is_bot,team,deck)
    values(room,i,u,'ArenaSql'||i,false,i,fixture_deck);
  end loop;
  insert into public.bf_matches(room_id,state,turn,deadline,scores)
  values(room,'completed',6,now(),array[8,12,4,2]) returning id into mid;
  perform public.bf_reward(mid);
  assert (select count(*) from public.bf_rewards where match_id=mid and outcome='win' and xp=120)=2, 'Top two online wins';
  assert (select count(*) from public.bf_rewards where match_id=mid and outcome='loss' and xp=40)=2, 'Bottom two online losses';
  assert (select winners from public.bf_matches where id=mid)=array[0,1], 'Both winning seats are recorded';
  select total_xp into prior_xp from public.profiles where id=auth.uid();
  perform public.bf_reward(mid);
  assert (select total_xp from public.profiles where id=auth.uid())=prior_xp, 'No duplicate online rewards';
end $test$;
rollback;
