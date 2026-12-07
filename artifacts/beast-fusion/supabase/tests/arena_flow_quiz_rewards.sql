begin;
do $test$
declare
 u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();outsider uuid:=gen_random_uuid();
 solo_id uuid:=gen_random_uuid();rid uuid:=gen_random_uuid();mid uuid:=gen_random_uuid();
 run_id uuid:=gen_random_uuid();qid uuid;answer_id uuid:=gen_random_uuid();
 wrong_id uuid:=gen_random_uuid();options jsonb;deck jsonb;receipt jsonb;result jsonb;
 before_xp integer;before_coins bigint;before_losses integer;n integer;expected integer;
 score integer[];cards jsonb;challenge jsonb;
begin
 insert into auth.users(id,email,raw_user_meta_data) values
  (u,u::text||'@arena-flow.test.invalid','{"username":"ArenaFlowQA"}'),
  (v,v::text||'@arena-flow.test.invalid','{"username":"ArenaOtherQA"}'),
  (outsider,outsider::text||'@arena-flow.test.invalid','{"username":"ArenaOutsiderQA"}');
 insert into public.profiles(id,username) values
  (u,'Flow'||substr(u::text,1,8)),(v,'Other'||substr(v::text,1,8)),
  (outsider,'Out'||substr(outsider::text,1,8)) on conflict(id) do nothing;
 insert into public.bf_wallets(user_id,balance) values(u,1000),(v,1000) on conflict(user_id) do nothing;
 insert into public.bf_arena_streaks(user_id,current_streak) values(u,3);
 perform set_config('request.jwt.claim.sub',u::text,true);

 cards:='[{"seat":0,"element":"Air","power":5,"rarity":"common","category":"Animal"},
  {"seat":1,"element":"Water","power":1,"rarity":"common","category":"Animal"}]';
 challenge:='{"biome":"Air","rank":"Highest"}';
 score:=public.bf_score_turn(cards,challenge,1);
 assert score=array[3,0],'Casual element +2 or Power +1 is incorrect';
 assert public.bf_score_turn(cards,challenge,6)=array[6,0],'Final turn was not exactly doubled';
 cards:='[{"seat":0,"element":"Air","secondary_element":"Water","power":5,"rarity":"mythical","category":"Fusion"},
  {"seat":1,"element":"Earth","power":1,"rarity":"common","category":"Animal"}]';
 challenge:='{"ranked":true,"biomes":["Air","Water"],"rank":"Highest","category":"Fusion"}';
 assert public.bf_score_turn(cards,challenge,1)=array[7,0],'Ranked dual elements/category/Mythic scoring changed incorrectly';
 assert public.bf_score_turn(cards,challenge,6)=array[14,0],'Ranked final scoring was not doubled';
 assert strpos(pg_get_functiondef('public.bf_resolve(uuid)'::regprocedure),$a$interval '2 seconds'$a$)>0,'Online reveal is not two seconds';

 select total_xp,losses into before_xp,before_losses from public.profiles where id=u;
 select balance into before_coins from public.bf_wallets where user_id=u;
 insert into public.matches(id,owner_id,mode,difficulty,deck_snapshot) values(solo_id,u,'1v1','normal','{"participants":[]}');
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.bf_solo_forfeit(solo_id);raise exception 'Unexpected authorized forfeit';
 exception when raise_exception then assert sqlerrm='Match not found';end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.bf_solo_forfeit(solo_id);perform public.bf_solo_forfeit(solo_id);
 result:=public.finish_match(solo_id);
 assert result->>'forfeited'='true' and (result->>'xp')::integer=0,'A forfeit could claim XP';
 assert (select forfeited and status='abandoned' and xp_awarded=0 from public.matches where id=solo_id),'Solo forfeit not recorded';
 assert (select total_xp=before_xp and losses=before_losses+1 from public.profiles where id=u),'Solo forfeit statistics/retry incorrect';
 assert (select balance=before_coins from public.bf_wallets where user_id=u),'Solo forfeit paid coins';
 assert (select current_streak=0 from public.bf_arena_streaks where user_id=u),'Forfeit did not reset streak';

 select jsonb_agg(jsonb_build_object('slot',i,'id',gen_random_uuid(),'element','Air','power',i%11)) into deck from generate_series(0,11)i;
 insert into public.bf_rooms(id,kind,mode,host_id,difficulty,status,wait_seconds,turn_seconds,grace_seconds,schedule,fill_at)
  values(rid,'private','1v1',u,'normal','active',10,30,30,'[]',clock_timestamp());
 insert into public.bf_seats(room_id,seat,user_id,username,is_bot,team,deck) values
  (rid,0,u,'Flow QA',false,0,deck),(rid,1,v,'Other QA',false,1,deck);
 insert into public.bf_matches(id,room_id,deadline,scores) values(mid,rid,clock_timestamp()+interval '30 seconds',array[10,0]);
 insert into public.bf_activity(user_id,room_id) values(u,rid),(v,rid);
 result:=public.bf_online_forfeit(rid);
 assert result->'self'->>'forfeited'='true','Online self state does not identify forfeit';
 perform public.bf_online_forfeit(rid);
 assert not exists(select 1 from public.bf_activity where user_id=u),'Forfeit still blocks new matches';
 update public.bf_seats set bot_controlled=false where room_id=rid and user_id=u;
 assert (select bot_controlled from public.bf_seats where room_id=rid and user_id=u),'Heartbeat undid forfeit takeover';
 begin
  insert into public.bf_submissions(match_id,turn,seat,slot,automatic) values(mid,1,0,0,false);
  raise exception 'Unexpected manual submission';
 exception when raise_exception then assert sqlerrm='This seat has forfeited the match';end;
 insert into public.bf_submissions(match_id,turn,seat,slot,automatic) values(mid,1,0,0,true);
 update public.bf_seats set bot_controlled=true where room_id=rid and user_id=v;
 update public.bf_matches set state='completed',turn=6 where id=mid;
 perform public.bf_reward(mid);perform public.bf_reward(mid);
 assert not exists(select 1 from public.bf_rewards where match_id=mid and user_id=u),'Online forfeiting player received a reward';
 assert exists(select 1 from public.bf_rewards where match_id=mid and user_id=v),'Ordinary disconnect takeover incorrectly lost rewards';
 assert (select total_xp=before_xp and losses=before_losses+2 from public.profiles where id=u),'Online forfeit paid XP or duplicated loss';
 assert (select balance=before_coins from public.bf_wallets where user_id=u),'Online forfeit paid coins';
 result:=public.bf_online_opponent_profile(mid,v);
 assert result->>'user_id'=v::text,'Completed opponent profile unavailable';
 assert public.bf_online_avatar_players(mid,u) @> array[u,v],'Match avatar roster is missing players';
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.bf_online_opponent_profile(mid,v);raise exception 'Unexpected profile access';
 exception when raise_exception then assert sqlerrm='This completed match profile is unavailable';end;
 begin perform public.bf_online_avatar_players(mid,outsider);raise exception 'Unexpected avatar access';
 exception when raise_exception then assert sqlerrm='Match avatars are unavailable';end;
 perform set_config('request.jwt.claim.sub',u::text,true);

 options:=jsonb_build_array(jsonb_build_object('id',answer_id,'name','Correct'),
  jsonb_build_object('id',wrong_id,'name','Wrong'),
  jsonb_build_object('id',gen_random_uuid(),'name','Wrong 2'),
  jsonb_build_object('id',gen_random_uuid(),'name','Wrong 3'));
 insert into public.bf_animal_quiz_runs(id,user_id,week_start,status)
  values(run_id,u,public.bf_ranked_week_start(clock_timestamp()),'playing');
 for n in 1..10 loop
  qid:=gen_random_uuid();
  update public.bf_animal_quiz_runs set status='playing' where id=run_id;
  insert into public.bf_animal_quiz_questions(id,run_id,ordinal,catalog_card_id,species,art_seed,element,options,correct_choice,correct_name,deadline_at)
   values(qid,run_id,n,gen_random_uuid(),'Test species',1,'Air',options,answer_id,'Correct',clock_timestamp()+interval '7 seconds');
  perform public.bf_animal_quiz_answer(u,qid,answer_id);
  select q.receipt into receipt from public.bf_animal_quiz_questions q where id=qid;
  expected:=case when n=10 then 12 else 2 end;
  assert (receipt->>'account_xp')::integer=expected and (receipt->>'coins')::integer=expected,'Quiz payout is incorrect';
 end loop;
 perform public.bf_animal_quiz_answer(u,qid,answer_id);
 assert (select score=10 from public.bf_animal_quiz_runs where id=run_id),'Duplicate answer increased score';
 assert (select total_xp=before_xp+30 from public.profiles where id=u),'Ten correct answers/retry did not award exactly 30 XP';
 assert (select balance=before_coins+30 from public.bf_wallets where user_id=u),'Ten correct answers/retry did not award exactly 30 coins';
 assert (receipt->>'milestone_bonus_coins')::integer=10,'Tenth answer has no bonus receipt';
end $test$;
select 'Arena flow and quiz reward checks passed' as result;
rollback;
