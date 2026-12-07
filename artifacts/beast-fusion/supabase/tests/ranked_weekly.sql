begin;
do $test$
declare users uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 wk date:='1970-01-12';gate_week date:='1970-01-05';uid uuid;i integer;j integer;n integer;before_effects integer;opened jsonb;state jsonb;
begin
 assert public.bf_ranked_week_start('2026-10-18 23:59:59.999+00')='2026-10-12',
  'The Eastern week remains open before local midnight Monday';
 assert public.bf_ranked_week_start('2026-10-19 00:00:00+00')='2026-10-12',
  'UTC Monday midnight is still Sunday evening in Eastern time';
 assert public.bf_ranked_week_start('2026-10-19 00:00:00-04')='2026-10-19',
  'The new Eastern week begins at local midnight Monday';
 assert not has_function_privilege('authenticated','public.bf_ranked_settle()','execute');
 assert not has_function_privilege('authenticated','public.bf_ranked_champion_bonus(uuid,text,date)','execute');
 assert not has_table_privilege('authenticated','public.bf_ranked_weekly_schedule','UPDATE');
 assert not has_table_privilege('authenticated','public.bf_ranked_weeks','INSERT');
 assert not has_table_privilege('authenticated','public.bf_ranked_effect_ownership','INSERT');
 -- Suppress other historical weeks inside rollback only; never award real users
 -- from test fixtures or depend on their current wins.
 insert into public.bf_ranked_weeks
 select distinct public.bf_ranked_week_start(completed_at),clock_timestamp(),'[]'::jsonb
  from public.bf_ranked_wins where completed_at<public.bf_ranked_week_start(clock_timestamp())::timestamp at time zone 'America/New_York'
 on conflict do nothing;
 for i in 1..6 loop
  uid:=users[i];
  insert into auth.users(id,email,raw_user_meta_data) values(uid,'weekly-'||uid||'@test.invalid',jsonb_build_object('username','WeeklyQA'||i));
  perform set_config('request.jwt.claim.sub',uid::text,true);perform public.initialize_profile();perform public.bf_care_tick();
  update public.bf_care_wallets set fusion_cells=0 where user_id=uid;
 end loop;
 insert into public.bf_ranked_wins(user_id,match_kind,match_id,completed_at)
   values(users[6],'solo',gen_random_uuid(),(gate_week::timestamp at time zone 'America/New_York')+interval '1 hour');
 assert public.bf_ranked_settle()=0,'No retroactive awards before the rollout week';
 update public.bf_ranked_weekly_schedule set first_week=gate_week;
 assert(select count(*)<100 from public.profiles),'Gate test requires fewer than 100 registered profiles';
 assert public.bf_ranked_settle()=1,'A closed week below the registration threshold should settle without prizes';
 assert(select results->0->>'rewards_skipped'='true'
   and results->0->>'reason'='registered_player_threshold'
   and (results->0->>'registered_players')::integer<100
   and (results->0->>'required_players')::integer=100
   from public.bf_ranked_weeks where week_start=gate_week),
  'Below-threshold settlement should record that prizes were skipped';
 assert not exists(select 1 from public.bf_coin_events where user_id=any(users) and event_key='ranked-week:'||gate_week),
  'A locked week must not issue coins';

 select count(*) into n from public.profiles;
 while n<100 loop
  uid:=gen_random_uuid();
  insert into auth.users(id,email,raw_user_meta_data)
   values(uid,'weekly-threshold-'||uid||'@test.invalid',jsonb_build_object('username','WeeklyThreshold'||left(replace(uid::text,'-',''),10)));
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform public.initialize_profile();
  select count(*) into n from public.profiles;
 end loop;
 for i in 1..6 loop
  for j in 1..(7-i) loop
   insert into public.bf_ranked_wins(user_id,match_kind,match_id,completed_at)
    values(users[i],'solo',gen_random_uuid(),(wk::timestamp at time zone 'America/New_York')+make_interval(hours=>j));
  end loop;
 end loop;
 -- Same date namespaces must preserve old monthly receipts/custom entitlements.
 insert into public.bf_ranked_seasons values(wk,clock_timestamp(),'[]');
 insert into public.bf_ranked_custom_requests(user_id,month) values(users[1],wk);
 assert public.bf_ranked_settle()=1;
 for i in 1..6 loop
  assert(select unique_crates=(array[10,5,3,2,1,0])[i] from public.bf_ranked_inventory where user_id=users[i]);
  assert(select amount=(public.bf_ranked_payout(i)->>'coins')::integer from public.bf_coin_events where user_id=users[i] and event_key='ranked-week:'||wk);
  assert(select fusion_cells=(public.bf_ranked_payout(i)->>'fusion_cells')::integer from public.bf_care_wallets where user_id=users[i]);
  assert(select count(*)=1 from public.bf_variant_ownership o join public.bf_card_variants v on v.id=o.variant_id where o.user_id=users[i] and v.ranked_prize);
  assert(select count(*)=case when i=1 then 1 else 0 end from public.bf_ranked_effect_ownership where user_id=users[i]);
 end loop;
 assert(select count(*)=2 from public.bf_ranked_custom_requests where user_id=users[1] and month=wk);
 assert public.bf_ranked_settle()=0;
 assert(select count(*)=6 from public.bf_coin_events where event_key='ranked-week:'||wk);
 -- All unopened Unique crates use the new rule; cached retries do not regrant.
 perform set_config('request.jwt.claim.sub',users[1]::text,true);
 select count(*) into before_effects from public.bf_ranked_effect_ownership where user_id=users[1];
 opened:=public.bf_ranked_action('open_unique',jsonb_build_object('request_id',gen_random_uuid()));
 assert opened->'reward'->>'effect' is null;
 assert opened->'reward'->'fusion'->>'tertiary_element' is not null;
 assert opened->'reward'->'fusion'->>'rarity'='mythical';
 assert(select count(*)=before_effects from public.bf_ranked_effect_ownership where user_id=users[1]);
 assert(select unique_crates=9 from public.bf_ranked_inventory where user_id=users[1]);
 -- A second completed week pays once, with an EXTRA ranked triple variant when
 -- every canonical effect is already owned. No endless generated effects.
 insert into public.bf_ranked_effect_ownership
 select users[1],key from public.bf_ranked_effects where length(key)<=30 on conflict do nothing;
 select count(*) into before_effects from public.bf_ranked_effect_ownership where user_id=users[1];
 insert into public.bf_ranked_wins(user_id,match_kind,match_id,completed_at)
 values(users[1],'solo',gen_random_uuid(),(wk+7)::timestamp at time zone 'America/New_York');
 assert public.bf_ranked_settle()=1;
 assert(select count(*)=before_effects from public.bf_ranked_effect_ownership where user_id=users[1]);
 assert(select results->0->'bonus_triple_variant' is not null and results->0->>'username_effect' is null from public.bf_ranked_weeks where week_start=wk+7);
 assert(select count(*)=1 from public.bf_variant_ownership o join public.bf_card_variants v on v.id=o.variant_id where o.user_id=users[1] and v.ranked_prize and v.label='Champion Encore · Week of '||(wk+7));
 assert public.bf_ranked_settle()=0;
 -- The current leaderboard excludes both historical and future-period wins,
 -- while permanent leagues/milestones retain lifetime wins.
 for j in 1..23 loop
  insert into public.bf_ranked_wins(user_id,match_kind,match_id,completed_at)
  values(users[1],'solo',gen_random_uuid(),public.bf_ranked_week_start(clock_timestamp())::timestamp at time zone 'America/New_York');
 end loop;
 insert into public.bf_ranked_wins(user_id,match_kind,match_id,completed_at)
 values(users[1],'solo',gen_random_uuid(),(public.bf_ranked_week_start(clock_timestamp())+7)::timestamp at time zone 'America/New_York');
 state:=public.bf_ranked_state();
 assert(state->>'wins')::integer=31;
 assert state->>'league'='Novice';
 assert(state->>'own_week_wins')::integer=23;
 assert jsonb_array_length(state->'weekly_rewards')=8;
 assert(state->'weekly_rewards'->1->>'unique_crates')::integer=5;
  assert(state->>'weekly_rewards_active'='true');
  assert(state->>'registered_players')::integer>=100;
 assert(state->>'week_start')::date=public.bf_ranked_week_start(clock_timestamp());
 raise notice 'PASS weekly boundaries, rollout, exact six-place payouts, first-only effects, Unique removal, all-effects triple variant, old receipts, idempotency, lifetime leagues and RLS.';
end $test$;
rollback;
