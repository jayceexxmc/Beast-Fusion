begin;

insert into auth.users(id,email,raw_user_meta_data) values
  ('47100000-0000-0000-0000-000000000001','community-schedule-admin@game.test','{"username":"CommunityScheduleAdmin"}'),
  ('47100000-0000-0000-0000-000000000002','community-schedule-player@game.test','{"username":"CommunitySchedulePlayer"}')
on conflict(id) do nothing;
insert into public.bf_admin_users(user_id)
values('47100000-0000-0000-0000-000000000001')
on conflict do nothing;

do $test$
declare
  v_admin_id uuid := '47100000-0000-0000-0000-000000000001';
  v_player_id uuid := '47100000-0000-0000-0000-000000000002';
  v_animal_id uuid := '47100000-0000-0000-0000-000000000011';
  v_current_week date := date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  v_scheduled_week date := v_current_week+14;
  v_next_week date := v_current_week+21;
  v_goal_id uuid;
  v_baseline bigint;
  v_result jsonb;
  v_player_state jsonb;
  v_future_event timestamptz;
  v_rejected boolean := false;
begin
  perform set_config('request.jwt.claim.sub',v_admin_id::text,true);

  insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
  values(v_animal_id,'Scheduled Goal Reward','Earth',4,'rare','Scheduled Goal Reward',471)
  on conflict(id) do nothing;
  insert into public.bf_shared_defaults(identity,exclusive)
  values('animal:'||v_animal_id::text,true)
  on conflict(identity) do update set exclusive=true;

  v_baseline:=public.bf_community_weekly_goal_progress('cards_collected',v_scheduled_week);
  v_result:=public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'id',null,'active',true,'start_date',v_scheduled_week::text,
    'title','Scheduled community goal','description','',
    'metric','cards_collected','target',1000000000000,
    'reward_kind','card','reward_key',v_animal_id,'reward_name',''
  ));
  v_goal_id:=(v_result->>'saved_setting_id')::uuid;
  assert v_goal_id is not null;
  assert (select setting.start_date=v_scheduled_week from public.bf_community_weekly_goal_settings setting where setting.id=v_goal_id),
    'The selected Eastern Monday is stored for the goal.';
  assert not exists (
    select 1 from public.bf_community_weekly_goal_runs run
    where run.goal_id=v_goal_id and run.week_start=v_current_week
  ), 'Saving a future schedule must not open a current-week run.';

  perform set_config('request.jwt.claim.sub',v_player_id::text,true);
  v_player_state:=public.bf_community_weekly_goal_state();
  assert not exists (
    select 1 from jsonb_array_elements(v_player_state) g where g->>'goal_id'=v_goal_id::text
  ), 'Players must not see a scheduled goal before its start week.';
  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
  values(v_player_id,'community-schedule-before-start','cards_collected','Animal',3,clock_timestamp());
  assert not exists (
    select 1 from public.bf_community_weekly_goal_runs run
    where run.goal_id=v_goal_id and run.week_start=v_current_week
  ), 'Events before the scheduled week must not create a run or accrue progress.';

  v_future_event:=((v_scheduled_week+1)::timestamp at time zone 'America/New_York')+interval '12 hours';
  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
  values(v_player_id,'community-schedule-on-start','cards_collected','Animal',2,v_future_event);
  assert exists (
    select 1 from public.bf_community_weekly_goal_runs run
    where run.goal_id=v_goal_id and run.week_start=v_scheduled_week and run.active and run.progress=v_baseline+2
  ), 'An event in the selected start week must open the run and count toward its shared progress.';

  perform public.bf_community_weekly_goal_ensure(v_next_week);
  assert exists (
    select 1 from public.bf_community_weekly_goal_runs run
    where run.goal_id=v_goal_id and run.week_start=v_next_week and run.active
  ), 'The active schedule must create the following weekly run.';

  perform set_config('request.jwt.claim.sub',v_admin_id::text,true);
  begin
    perform public.bf_admin_community_weekly_goal_save(jsonb_build_object(
      'id',null,'active',true,'start_date',(v_scheduled_week+1)::text,
      'title','Invalid Tuesday schedule','description','',
      'metric','cards_collected','target',1000000000000,
      'reward_kind','card','reward_key',v_animal_id,'reward_name',''
    ));
  exception when others then
    v_rejected:=sqlerrm ilike '%Monday%';
  end;
  assert v_rejected, 'The server must reject non-Monday schedule dates.';
  assert not exists (
    select 1 from public.bf_community_weekly_goal_settings setting where setting.title='Invalid Tuesday schedule'
  ), 'A rejected schedule must not leave a saved setting.';

  raise notice 'PASS: scheduled community goals remain hidden and inactive before their Eastern Monday, activate on that week, repeat, and reject non-Monday dates.';
end
$test$;

rollback;
