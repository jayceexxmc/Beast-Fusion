begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

insert into public.bf_quest_minigame_modes(game,mode) values
  ('complex','match'),
  ('rogue_run','battle')
on conflict do nothing;

create or replace function public.bf_quest_capture_complex_match_win()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if new.outcome='win' then
    perform public.bf_quest_record_event(
      new.user_id,
      'complex-mode-win:'||new.match_id::text,
      'minigame_win',
      'complex:match',
      1,
      new.created_at
    );
  end if;
  return new;
end;
$$;
revoke all on function public.bf_quest_capture_complex_match_win() from public,anon,authenticated;
drop trigger if exists bf_quest_capture_complex_match_win on public.bf_complex_match_rewards;
create trigger bf_quest_capture_complex_match_win
  after insert on public.bf_complex_match_rewards
  for each row execute function public.bf_quest_capture_complex_match_win();

create or replace function public.bf_quest_capture_rogue_run_win()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_user uuid;
begin
  if new.status<>'complete'
    or (tg_op='UPDATE' and old.status='complete') then
    return new;
  end if;
  select run.user_id into v_user
  from public.bf_complex_roguelite_runs run
  where run.id=new.run_id;
  perform public.bf_quest_record_event(
    v_user,
    'rogue-run-battle-win:'||new.id::text,
    'minigame_win',
    'rogue_run:battle',
    1,
    coalesce(new.settled_at,new.created_at)
  );
  return new;
end;
$$;
revoke all on function public.bf_quest_capture_rogue_run_win() from public,anon,authenticated;
drop trigger if exists bf_quest_capture_rogue_run_win on public.bf_complex_roguelite_battles;
create trigger bf_quest_capture_rogue_run_win
  after insert or update on public.bf_complex_roguelite_battles
  for each row execute function public.bf_quest_capture_rogue_run_win();

insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
select reward.user_id,
  'complex-mode-win:'||reward.match_id::text,
  'minigame_win',
  'complex:match',
  1,
  reward.created_at
from public.bf_complex_match_rewards reward
join public.bf_complex_matches match_row on match_row.id=reward.match_id
where reward.outcome='win'
  and match_row.roguelite_run_id is null
on conflict(user_id,event_key) do nothing;

insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
select run.user_id,
  'rogue-run-battle-win:'||battle.id::text,
  'minigame_win',
  'rogue_run:battle',
  1,
  coalesce(battle.settled_at,battle.created_at)
from public.bf_complex_roguelite_battles battle
join public.bf_complex_roguelite_runs run on run.id=battle.run_id
where battle.status='complete'
on conflict(user_id,event_key) do nothing;

do $patch_quest_titles$
declare
  definition text;
  old_title_prefix text:=$old$'Win '||replace(m.mode,'_',' ')||' '||case m.game$old$;
  new_title_prefix text:=$new$case
        when m.game='complex' then 'Win Complex Mode matches'
        when m.game='rogue_run' then 'Win Rogue Run battles'
        else 'Win '||replace(m.mode,'_',' ')||' '||case m.game$new$;
  old_title_suffix text:=$old$else initcap(replace(m.game,'_',' '))||' games' end as title,$old$;
  new_title_suffix text:=$new$else initcap(replace(m.game,'_',' '))||' games' end end as title,$new$;
begin
  select pg_get_functiondef('public.bf_quest_state()'::regprocedure) into definition;
  if position('when m.game=''complex'' then ''Win Complex Mode matches''' in definition)>0
    and position('when m.game=''rogue_run'' then ''Win Rogue Run battles''' in definition)>0 then
    return;
  end if;
  if position(old_title_prefix in definition)=0
    or position(old_title_suffix in definition)=0 then
    raise exception 'Expected lifetime quest title expression was not found';
  end if;
  definition:=replace(definition,old_title_prefix,new_title_prefix);
  definition:=replace(definition,old_title_suffix,new_title_suffix);
  execute definition;
end
$patch_quest_titles$;

do $assert_quest_rules$
begin
  if (select count(*) from public.bf_quest_minigame_modes where game='complex' and mode='match')<>1
    or (select count(*) from public.bf_quest_minigame_modes where game='rogue_run' and mode='battle')<>1 then
    raise exception 'Complex Mode or Rogue Run lifetime quest mode is missing or duplicated';
  end if;
  if public.bf_quest_milestone_target('wins:complex:match',0) is distinct from 10
    or public.bf_quest_milestone_target('wins:complex:match',1) is distinct from 20
    or public.bf_quest_milestone_target('wins:rogue_run:battle',0) is distinct from 10
    or public.bf_quest_milestone_target('wins:rogue_run:battle',1) is distinct from 20
    or public.bf_quest_milestone_target('wins:blackjack:dealer',0) is distinct from 10 then
    raise exception 'Complex Mode, Rogue Run, or existing minigame milestone targets changed';
  end if;
end
$assert_quest_rules$;

select pg_notify('pgrst','reload schema');
commit;
