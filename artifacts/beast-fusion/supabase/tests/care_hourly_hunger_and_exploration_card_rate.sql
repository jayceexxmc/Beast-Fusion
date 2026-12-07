\set ON_ERROR_STOP on
begin;
do $test$
declare
 u uuid:=gen_random_uuid();
 c uuid;
 r jsonb;
 previous_stamp timestamptz;
 minutes integer;
begin
 insert into auth.users(id,email,raw_user_meta_data)
 values(u,u||'@care-hourly.test',jsonb_build_object('username','CareHourlyQA'||left(u::text,8)));
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.initialize_profile();
 select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
 assert c is not null;
 perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

 update public.bf_companions
  set hunger=100,hunger_updated_at=clock_timestamp()-interval '1 hour 1 second'
  where user_id=u and card_id=c;
 perform public.bf_care_tick();
 assert (select hunger=90 from public.bf_companions where user_id=u and card_id=c);
 assert (select hunger_updated_at>clock_timestamp()-interval '5 seconds'
  from public.bf_companions where user_id=u and card_id=c);

 update public.bf_companions
  set hunger=90,hunger_updated_at=clock_timestamp()-interval '59 minutes'
  where user_id=u and card_id=c
  returning hunger_updated_at into previous_stamp;
 perform public.bf_care_tick();
 assert (select hunger=90 and hunger_updated_at=previous_stamp
  from public.bf_companions where user_id=u and card_id=c);

 for minutes in 1..60 loop
  r:=public.bf_exploration_rewards(minutes);
  assert (r#>>'{card,chance}')::numeric=5;
  assert round((r#>>'{coins,chance}')::numeric+(r#>>'{food,chance}')::numeric+
    (r#>>'{xp_gain,chance}')::numeric+(r#>>'{card,chance}')::numeric,2)=95;
 end loop;

 r:=public.bf_exploration_trip_rewards(1,'short');
 assert (r#>>'{card,chance}')::numeric=5 and (r#>>'{card,amount}')::integer=1;
 r:=public.bf_exploration_trip_rewards(30,'long');
 assert (r#>>'{card,chance}')::numeric=5 and (r#>>'{card,amount}')::integer=2;
 r:=public.bf_exploration_trip_rewards(60,'deep');
 assert (r#>>'{card,chance}')::numeric=5 and (r#>>'{card,amount}')::integer=3;

 raise notice 'PASS: hunger drops 10 per full elapsed hour; exploration card chance remains exactly 5%% at every duration and tier.';
end $test$;
rollback;
