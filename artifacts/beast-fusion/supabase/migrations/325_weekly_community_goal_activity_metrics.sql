begin;
set local lock_timeout = '5s';

alter table public.bf_community_weekly_goal_settings
  drop constraint if exists bf_community_weekly_goal_settings_metric_check;
alter table public.bf_community_weekly_goal_settings
  add constraint bf_community_weekly_goal_settings_metric_check
  check (metric in (
    'cards_collected',
    'coins_gained',
    'coins_spent',
    'minigames_played',
    'battles_played',
    'fusions_created',
    'crates_opened'
  ));

alter table public.bf_community_weekly_goal_runs
  drop constraint if exists bf_community_weekly_goal_runs_metric_check;
alter table public.bf_community_weekly_goal_runs
  add constraint bf_community_weekly_goal_runs_metric_check
  check (metric in (
    'cards_collected',
    'coins_gained',
    'coins_spent',
    'minigames_played',
    'battles_played',
    'fusions_created',
    'crates_opened'
  ));

alter table public.bf_quest_events
  drop constraint if exists bf_quest_events_event_kind_check;
alter table public.bf_quest_events
  add constraint bf_quest_events_event_kind_check
  check (event_kind in (
    'minigame_win',
    'minigames_played',
    'battles_played',
    'coins_gained',
    'coins_spent',
    'cards_collected',
    'card_rarity_collected',
    'crates_purchased',
    'crates_opened',
    'fusions_created',
    'animal_quiz_streak5',
    'bible_visit',
    'spinner_spin',
    'trophies_collected'
  ));

do $community_goal_functions$
declare
  admin_definition text := pg_get_functiondef(
    'public.bf_admin_community_weekly_goal_save(jsonb)'::regprocedure
  );
  capture_definition text := pg_get_functiondef(
    'public.bf_community_weekly_goal_capture_event()'::regprocedure
  );
  complete_definition text := pg_get_functiondef(
    'public.bf_community_weekly_goal_complete(date)'::regprocedure
  );
  old_metric_check text := $old$coalesce(p_payload->>'metric', '') not in ('cards_collected', 'coins_gained')$old$;
  new_metric_check text := $new$coalesce(p_payload->>'metric', '') not in (
      'cards_collected',
      'coins_gained',
      'coins_spent',
      'minigames_played',
      'battles_played',
      'fusions_created',
      'crates_opened'
    )$new$;
  old_capture_check text := $old$if new.event_kind not in ('cards_collected', 'coins_gained') then$old$;
  new_capture_check text := $new$if new.event_kind not in (
    'cards_collected',
    'coins_gained',
    'coins_spent',
    'minigames_played',
    'battles_played',
    'fusions_created',
    'crates_opened'
  ) then$new$;
  old_completion_body text := $old$body_value := 'The community reached ' || goal.target::text || ' ' ||
    case goal.metric when 'cards_collected' then 'cards' else 'coins' end ||
    ' this week. Claim the exclusive ' || goal.reward_name || ' from your Inbox.';$old$;
  new_completion_body text := $new$body_value := case goal.metric
    when 'cards_collected' then 'The community collected ' || goal.target::text || ' card copies this week.'
    when 'coins_gained' then 'The community earned ' || goal.target::text || ' coins this week.'
    when 'coins_spent' then 'The community spent ' || goal.target::text || ' coins this week.'
    when 'minigames_played' then 'The community played ' || goal.target::text || ' minigames this week.'
    when 'battles_played' then 'The community played ' || goal.target::text || ' battles this week.'
    when 'fusions_created' then 'The community made ' || goal.target::text || ' fusions this week.'
    when 'crates_opened' then 'The community opened ' || goal.target::text || ' crates this week.'
    else 'The community reached its weekly goal.'
  end || ' Claim the exclusive ' || goal.reward_name || ' from your Inbox.';$new$;
begin
  if position(old_metric_check in admin_definition) > 0 then
    admin_definition := replace(admin_definition, old_metric_check, new_metric_check);
  elsif position(new_metric_check in admin_definition) = 0 then
    raise exception 'Unexpected weekly-goal save validation; inspect before adding activity metrics';
  end if;
  execute admin_definition;

  if position(old_capture_check in capture_definition) > 0 then
    capture_definition := replace(capture_definition, old_capture_check, new_capture_check);
  elsif position(new_capture_check in capture_definition) = 0 then
    raise exception 'Unexpected weekly-goal event filter; inspect before adding activity metrics';
  end if;
  execute capture_definition;

  if position(old_completion_body in complete_definition) > 0 then
    complete_definition := replace(complete_definition, old_completion_body, new_completion_body);
  elsif position(new_completion_body in complete_definition) = 0 then
    raise exception 'Unexpected weekly-goal completion message; inspect before adding activity metrics';
  end if;
  execute complete_definition;
end
$community_goal_functions$;

create or replace function public.bf_quest_capture_coin_spend()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.balance < old.balance then
    perform public.bf_quest_record_event(
      new.user_id,
      'wallet-spend:' || gen_random_uuid()::text,
      'coins_spent',
      'wallet',
      old.balance - new.balance,
      clock_timestamp()
    );
  end if;
  return new;
end;
$$;
revoke all on function public.bf_quest_capture_coin_spend() from public, anon, authenticated;
drop trigger if exists bf_quest_capture_coin_spend on public.bf_wallets;
create trigger bf_quest_capture_coin_spend
  after update of balance on public.bf_wallets
  for each row
  when (old.balance > new.balance)
  execute function public.bf_quest_capture_coin_spend();

create or replace function public.bf_quest_capture_minigame_play()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.bf_quest_record_event(
    new.user_id,
    'minigame-played:' || new.game || ':' || new.match_id::text,
    'minigames_played',
    new.game || ':' || new.mode,
    1,
    new.completed_at
  );
  return new;
end;
$$;
revoke all on function public.bf_quest_capture_minigame_play() from public, anon, authenticated;
drop trigger if exists bf_quest_capture_minigame_play on public.bf_minigame_records;
create trigger bf_quest_capture_minigame_play
  after insert on public.bf_minigame_records
  for each row
  execute function public.bf_quest_capture_minigame_play();

create or replace function public.bf_quest_capture_battle_play()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.bf_quest_record_event(
    new.user_id,
    'battle-played:' || new.match_id::text,
    'battles_played',
    new.outcome,
    1,
    new.created_at
  );
  return new;
end;
$$;
revoke all on function public.bf_quest_capture_battle_play() from public, anon, authenticated;
drop trigger if exists bf_quest_capture_battle_play on public.bf_rewards;
create trigger bf_quest_capture_battle_play
  after insert on public.bf_rewards
  for each row
  execute function public.bf_quest_capture_battle_play();

-- Carry this week's completed matches into the new counters so a goal selected
-- after this migration still reflects activity earlier in the same Eastern week.
with week_bounds as (
  select date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date as week_start
)
insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
select r.user_id,
       'minigame-played:' || r.game || ':' || r.match_id::text,
       'minigames_played',
       r.game || ':' || r.mode,
       1,
       r.completed_at
from public.bf_minigame_records r
cross join week_bounds w
where r.completed_at >= (w.week_start::timestamp at time zone 'America/New_York')
  and r.completed_at < ((w.week_start + 7)::timestamp at time zone 'America/New_York')
on conflict (user_id, event_key) do nothing;

with week_bounds as (
  select date_trunc('week', clock_timestamp() at time zone 'America/New_York')::date as week_start
)
insert into public.bf_quest_events(user_id, event_key, event_kind, dimension, amount, occurred_at)
select r.user_id,
       'battle-played:' || r.match_id::text,
       'battles_played',
       r.outcome,
       1,
       r.created_at
from public.bf_rewards r
cross join week_bounds w
where r.created_at >= (w.week_start::timestamp at time zone 'America/New_York')
  and r.created_at < ((w.week_start + 7)::timestamp at time zone 'America/New_York')
on conflict (user_id, event_key) do nothing;

notify pgrst, 'reload schema';
commit;
