begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create or replace function public.bf_quest_care_level_progress(p_user uuid)
returns bigint
language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(sum(e.amount),0)::bigint
  from public.bf_quest_events e
  where e.user_id=p_user
    and e.event_kind='care_levels_claimed'
    and e.dimension='care_den'
$$;
revoke all on function public.bf_quest_care_level_progress(uuid)
  from public,anon,authenticated;

create or replace function public.bf_quest_capture_care_level_claim()
returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  levels_claimed bigint:=coalesce(nullif(new.event->>'levels_claimed','')::bigint,0);
begin
  if levels_claimed>0 then
    perform public.bf_quest_record_event(
      new.user_id,
      'care-level-claim:'||new.request_id::text,
      'care_levels_claimed',
      'care_den',
      levels_claimed,
      new.created_at
    );
  end if;
  return new;
end
$$;
revoke all on function public.bf_quest_capture_care_level_claim()
  from public,anon,authenticated;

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
    'trophies_collected',
    'care_levels_claimed'
  ));

drop trigger if exists bf_quest_capture_care_level_claim
  on public.bf_care_level_batch_receipts;
create trigger bf_quest_capture_care_level_claim
  after insert on public.bf_care_level_batch_receipts
  for each row execute function public.bf_quest_capture_care_level_claim();

-- Backfill successful historical pet-level claims so existing players keep
-- their progress when the lifetime milestone becomes available.
insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
select receipt.user_id,
  'care-level-claim:'||receipt.request_id::text,
  'care_levels_claimed',
  'care_den',
  (receipt.event->>'levels_claimed')::bigint,
  receipt.created_at
from public.bf_care_level_batch_receipts receipt
where coalesce((receipt.event->>'levels_claimed')::bigint,0)>0
on conflict(user_id,event_key) do nothing;

do $patch_milestone_target$
declare
  definition text;
  old_tail text:=$old$
  end if;
  return null;$old$;
  new_tail text:=$new$
  elsif p_quest_id='care_levels_claimed' then
    return (p_step+1)*10;
  end if;
  return null;$new$;
begin
  definition:=pg_get_functiondef(
    'public.bf_quest_milestone_target(text,integer)'::regprocedure
  );
  if position('p_quest_id=''care_levels_claimed''' in definition)>0 then
    raise exception 'Care Den level milestones are already installed';
  end if;
  if position(old_tail in definition)=0 then
    raise exception 'Could not locate the end of the lifetime milestone target rules';
  end if;
  execute replace(definition,old_tail,new_tail);
end
$patch_milestone_target$;

create or replace function public.bf_quest_care_level_lifelong_state(p_user uuid)
returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  with step_value as (
    select count(*)::integer as step
    from public.bf_quest_claims c
    where c.user_id=p_user
      and c.period='lifetime'
      and c.quest_id='care_levels_claimed'
  ), goal as (
    select public.bf_quest_care_level_progress(p_user) as progress,
      public.bf_quest_milestone_target('care_levels_claimed',step_value.step) as target
    from step_value
  )
  select jsonb_build_array(jsonb_build_object(
    'id','care_levels_claimed',
    'period','lifetime',
    'title','Care Den level-ups',
    'description','Claim Care Den pet levels. Every 10 claimed levels reaches another milestone.',
    'progress',goal.progress,
    'target',goal.target,
    'completed',goal.progress>=goal.target,
    'claimed',false,
    'rewards',jsonb_build_object(
      'coins',500,
      'accountXp',500,
      'randomCrates',1,
      'fusionCells',public.bf_quest_milestone_fusion_cells(p_user,'care_levels_claimed')
    )
  ))
  from goal
$$;
revoke all on function public.bf_quest_care_level_lifelong_state(uuid)
  from public,anon,authenticated;

do $patch_quest_state$
declare
  definition text;
  old_call text:='public.bf_quest_fusion_lifelong_state(uid)';
  new_call text:='public.bf_quest_fusion_lifelong_state(uid)||public.bf_quest_care_level_lifelong_state(uid)';
begin
  definition:=pg_get_functiondef('public.bf_quest_state()'::regprocedure);
  if position('bf_quest_care_level_lifelong_state(uid)' in definition)>0 then
    raise exception 'Care Den lifetime milestone is already attached to the quest board';
  end if;
  if position(old_call in definition)=0 then
    raise exception 'Could not locate the existing lifelong quest state assembly';
  end if;
  execute replace(definition,old_call,new_call);
end
$patch_quest_state$;

do $patch_quest_claim$
declare
  definition text;
  updated_definition text;
  old_allowlist text:=$old$and p_quest_id<>'fusions_created' then$old$;
  new_allowlist text:=$new$and p_quest_id not in ('fusions_created','care_levels_claimed') then$new$;
  old_progress text:=$old$    elsif p_quest_id='fusions_created' then
      progress_value:=public.bf_quest_progress(uid,'fusion',null,null,null);
    else$old$;
  new_progress text:=$new$    elsif p_quest_id='fusions_created' then
      progress_value:=public.bf_quest_progress(uid,'fusion',null,null,null);
    elsif p_quest_id='care_levels_claimed' then
      progress_value:=public.bf_quest_care_level_progress(uid);
    else$new$;
begin
  definition:=pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure);
  if position('p_quest_id=''care_levels_claimed''' in definition)>0 then
    raise exception 'Care Den lifetime milestone claims are already enabled';
  end if;

  updated_definition:=replace(definition,old_allowlist,new_allowlist);
  if updated_definition=definition then
    raise exception 'Could not locate the lifelong quest claim allowlist';
  end if;
  definition:=updated_definition;

  updated_definition:=replace(definition,old_progress,new_progress);
  if updated_definition=definition then
    raise exception 'Could not locate the lifelong quest claim progress selection';
  end if;
  execute updated_definition;
end
$patch_quest_claim$;

do $assert_care_level_milestones$
declare
  care_quest jsonb;
begin
  if array[
      public.bf_quest_milestone_target('care_levels_claimed',0),
      public.bf_quest_milestone_target('care_levels_claimed',1),
      public.bf_quest_milestone_target('care_levels_claimed',2)
    ] is distinct from array[10,20,30] then
    raise exception 'Care Den lifetime milestone targets are incorrect';
  end if;
  care_quest:=public.bf_quest_care_level_lifelong_state(
    '00000000-0000-0000-0000-000000000000'::uuid
  )->0;
  if care_quest->>'id'<>'care_levels_claimed'
    or care_quest->>'period'<>'lifetime'
    or (care_quest->>'target')::integer<>10 then
    raise exception 'Care Den level milestone preview is not available';
  end if;
end
$assert_care_level_milestones$;

select pg_notify('pgrst','reload schema');
commit;
