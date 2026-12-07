begin;
do $$declare u uuid:=gen_random_uuid();c uuid;r jsonb;s jsonb;req uuid;failed boolean;won boolean:=false;prior bigint;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,'care-upgrade-'||u||'@example.test','{"username":"CareUpgradeQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select id into c from public.cards where owner_id=u order by id limit 1;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
 update public.bf_companions set xp=100,last_tick=clock_timestamp() where card_id=c;
 s:=public.bf_care_state();
 assert(s#>>'{progress,xp}')::integer=100 and(s#>>'{progress,needed}')::integer=800;
 assert not(s#>>'{progress,ready}')::boolean;
 failed:=false;
 begin perform public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',gen_random_uuid()));
 exception when others then failed:=true;end;assert failed;
 update public.bf_companions set xp=575,last_tick=clock_timestamp()-interval '30 hours' where card_id=c;
 s:=public.bf_care_state();
 assert(s#>>'{progress,xp}')::integer=875 and(s#>>'{progress,ready}')::boolean;
 assert(public.bf_care_state()#>>'{progress,xp}')::integer=875;
 req:=gen_random_uuid();
 r:=public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',req));
 assert(r#>>'{state,progress,level}')::integer=2 and(r#>>'{state,progress,needed}')::bigint=public.bf_care_xp_needed(2::bigint);
 assert(r#>>'{state,progress,xp}')::integer=75;
 s:=public.bf_care_action('claim_level',jsonb_build_object('level',1,'request_id',req));
 assert s->'event'=r->'event';
 assert(s#>>'{state,progress,level}')::integer=2;
 select total_xp into prior from public.profiles where id=u;
 for i in 1..100 loop
  update public.bf_companions set level=1,xp=50,last_tick=clock_timestamp() where card_id=c;
  update public.bf_care_active set last_battle_at=null where user_id=u;
  req:=gen_random_uuid();
  r:=public.bf_care_action('battle',jsonb_build_object('request_id',req));
  if (r#>>'{event,roll}')::integer>=4 then
   assert(r#>>'{event,xp_change}')::integer=50;
   assert(r#>>'{state,progress,xp}')::integer=100;
   s:=public.bf_care_action('battle',jsonb_build_object('request_id',req));
   assert s->'event'=r->'event' and(s#>>'{state,progress,xp}')::integer=100;
   won:=true;exit;
  else assert(r#>>'{event,xp_change}')::integer=-10;end if;
 end loop;
 assert won;
 assert(select total_xp=prior from public.profiles where id=u);
 update public.bf_companions set xp=190 where card_id=c;
 update public.bf_care_active set last_battle_at=null where user_id=u;
 for i in 1..100 loop
  update public.bf_companions set xp=190 where card_id=c;
  update public.bf_care_active set last_battle_at=null where user_id=u;
  r:=public.bf_care_action('battle',jsonb_build_object('request_id',gen_random_uuid()));
  if(r#>>'{event,roll}')::integer>=4 then
    assert(r#>>'{state,progress,xp}')::integer=240 and(r#>>'{event,xp_change}')::integer=50;exit;
  end if;
 end loop;
 assert(public.bf_reward_odds()#>>'{care_battle,win_card_xp}')::integer=50;
 assert public.level_for_xp(100)=2; -- Account XP curve unchanged.
  raise notice 'PASS: Care Den thresholds, uncapped passive XP, manual claim preserves excess, spar 50/-10, retry safety and published odds.';
end $$;
rollback;
