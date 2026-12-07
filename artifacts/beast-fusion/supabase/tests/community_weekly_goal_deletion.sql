\set ON_ERROR_STOP on
begin;
select set_config('bf.golden_roll_suppressed','on',true);

insert into auth.users(id,email,raw_user_meta_data) values
  ('46400000-0000-0000-0000-000000000001','goal-delete-admin@game.test','{"username":"GoalDeleteAdmin"}'),
  ('46400000-0000-0000-0000-000000000002','goal-delete-player@game.test','{"username":"GoalDeletePlayer"}')
on conflict(id) do nothing;
insert into public.bf_admin_users(user_id)
values ('46400000-0000-0000-0000-000000000001')
on conflict do nothing;

do $test$
declare
  admin_id uuid := '46400000-0000-0000-0000-000000000001';
  player_id uuid := '46400000-0000-0000-0000-000000000002';
  reward_id uuid;
  completed_goal_id uuid;
  incomplete_goal_id uuid;
  completed_message_id uuid;
  week_value date := date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date;
  baseline bigint;
  frozen_progress bigint;
  state_json jsonb;
  failed boolean;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub', player_id::text, true);
  perform public.initialize_profile();
  perform set_config('request.jwt.claim.sub', admin_id::text, true);

  select id into reward_id from public.bf_active_animal_catalog order by id limit 1;
  assert reward_id is not null, 'The test catalog needs an active animal reward.';
  insert into public.bf_shared_defaults(identity,exclusive)
  values ('animal:' || reward_id::text,true)
  on conflict(identity) do update set exclusive=true;

  baseline := public.bf_community_weekly_goal_progress('cards_collected',week_value);
  state_json := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'id',null,'active',true,'title','Deletion test · completed',
    'description','','metric','cards_collected','target',baseline+1,
    'reward_kind','card','reward_key',reward_id,'reward_name',''
  ));
  completed_goal_id := (state_json->>'saved_setting_id')::uuid;
  update public.bf_community_weekly_goal_runs
  set progress=target
  where goal_id=completed_goal_id and week_start=week_value;
  perform public.bf_community_weekly_goal_complete(week_value);
  select inbox_message_id into completed_message_id
  from public.bf_community_weekly_goal_runs
  where goal_id=completed_goal_id and week_start=week_value;
  assert completed_message_id is not null, 'The completed goal should already have sent its reward.';

  state_json := public.bf_admin_community_weekly_goal_save(jsonb_build_object(
    'id',null,'active',true,'title','Deletion test · in progress',
    'description','','metric','cards_collected','target',baseline+100,
    'reward_kind','card','reward_key',reward_id,'reward_name',''
  ));
  incomplete_goal_id := (state_json->>'saved_setting_id')::uuid;
  select progress into frozen_progress from public.bf_community_weekly_goal_runs
  where goal_id=incomplete_goal_id and week_start=week_value;

  state_json := public.bf_admin_community_weekly_goal_delete(incomplete_goal_id);
  assert (select active=false and deleted_at is not null from public.bf_community_weekly_goal_settings where id=incomplete_goal_id),
    'Deleting an unfinished goal should deactivate and hide its configuration.';
  assert (select active=false and completed_at is null from public.bf_community_weekly_goal_runs where goal_id=incomplete_goal_id and week_start=week_value),
    'An unfinished run should be retained but stopped.';
  assert not exists (
    select 1 from jsonb_array_elements(state_json->'settings') s where s->>'id'=incomplete_goal_id::text
  ), 'Deleted goals should disappear from the admin settings list.';

  perform set_config('request.jwt.claim.sub', player_id::text, true);
  state_json := public.bf_community_weekly_goal_state();
  assert not exists (
    select 1 from jsonb_array_elements(state_json) g where g->>'goal_id'=incomplete_goal_id::text
  ), 'Deleted goals should disappear from the player Home state.';
  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
  values (player_id,'community-goal-delete:'||incomplete_goal_id::text,'cards_collected','Animal',1,clock_timestamp());
  assert (select progress=frozen_progress and active=false from public.bf_community_weekly_goal_runs
    where goal_id=incomplete_goal_id and week_start=week_value),
    'Later events must not change a deleted goal’s frozen progress.';

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  failed := false;
  begin
    perform public.bf_admin_community_weekly_goal_save(jsonb_build_object(
      'id',incomplete_goal_id,'active',true,'title','Try to restore deleted goal',
      'description','','metric','cards_collected','target',baseline+100,
      'reward_kind','card','reward_key',reward_id,'reward_name',''
    ));
  exception when others then failed := true;
  end;
  assert failed, 'A deleted goal must not be restored by saving a stale form.';

  perform public.bf_admin_community_weekly_goal_delete(completed_goal_id);
  assert (select completed_at is not null and inbox_message_id=completed_message_id
      from public.bf_community_weekly_goal_runs
      where goal_id=completed_goal_id and week_start=week_value),
    'Deleting a completed goal must retain its completed history.';
  assert exists (
    select 1 from public.bf_inbox_recipients
    where message_id=completed_message_id and user_id=player_id and claimed_at is null
  ), 'Rewards sent before deletion must remain claimable.';

  perform set_config('request.jwt.claim.sub', player_id::text, true);
  state_json := public.bf_community_weekly_goal_state();
  assert not exists (
    select 1 from jsonb_array_elements(state_json) g
    where g->>'goal_id' in (incomplete_goal_id::text,completed_goal_id::text)
  ), 'Neither deleted goal should remain visible to players.';

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  state_json := public.bf_admin_community_weekly_goal_state();
  assert not exists (
    select 1 from jsonb_array_elements(state_json->'settings') s
    where s->>'id' in (incomplete_goal_id::text,completed_goal_id::text)
  ) and not exists (
    select 1 from jsonb_array_elements(state_json->'current_week') r
    where r->>'goal_id' in (incomplete_goal_id::text,completed_goal_id::text)
  ), 'Deleted goals should be omitted from all active admin views.';

  raise notice 'PASS: admins can remove goals from Home while progress stops and completed Inbox rewards remain claimable.';
end;
$test$;

rollback;
