begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

insert into public.bf_quest_minigame_modes(game,mode)
values ('beast-peggle','solo'),('trophy_wars','solo')
on conflict(game,mode) do nothing;

create or replace function public.bf_quest_capture_beast_peggle_win()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if new.status='won' and old.status is distinct from 'won' then
    perform public.bf_quest_record_event(
      new.user_id,
      'minigame-win:beast-peggle:'||new.id::text,
      'minigame_win',
      'beast-peggle:solo',
      1::bigint,
      coalesce(new.ended_at,clock_timestamp())
    );
  end if;
  return new;
end
$$;
revoke all on function public.bf_quest_capture_beast_peggle_win()
  from public,anon,authenticated;

drop trigger if exists bf_quest_capture_beast_peggle_win on public.bf_peggle_levels;
create trigger bf_quest_capture_beast_peggle_win
  after update of status on public.bf_peggle_levels
  for each row execute function public.bf_quest_capture_beast_peggle_win();

insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
select records.user_id,
  'minigame-win:beast-peggle:baseline',
  'minigame_win',
  'beast-peggle:solo',
  records.total_wins,
  records.updated_at
from public.bf_peggle_records records
where records.total_wins>0
  and not exists (
    select 1 from public.bf_quest_events events
    where events.user_id=records.user_id
      and events.event_kind='minigame_win'
      and events.dimension='beast-peggle:solo'
  )
on conflict(user_id,event_key) do nothing;

do $patch_milestone_target$
declare
  definition text;
  old_rule text:=$old$or split_part(p_quest_id,':',2)='trophy_wars' then$old$;
  new_rule text:=$new$or split_part(p_quest_id,':',2) in ('trophy_wars','beast-peggle') then$new$;
begin
  definition:=pg_get_functiondef(
    'public.bf_quest_milestone_target(text,integer)'::regprocedure
  );
  if position(new_rule in definition)=0 then
    if position(old_rule in definition)=0 then
      raise exception 'Could not find the Trophy Wars milestone target rule';
    end if;
    execute replace(definition,old_rule,new_rule);
  end if;
end
$patch_milestone_target$;

do $patch_beast_peggle_title$
declare
  definition text;
  old_label text:=$old$when 'connect_four' then 'Connect Four games'$old$;
  new_label text:=$new$when 'connect_four' then 'Connect Four games'
        when 'beast-peggle' then 'Beast Peggle levels'$new$;
begin
  definition:=pg_get_functiondef('public.bf_quest_state()'::regprocedure);
  if position(new_label in definition)=0 then
    if position(old_label in definition)=0 then
      raise exception 'Could not find the minigame milestone title rule';
    end if;
    execute replace(definition,old_label,new_label);
  end if;
end
$patch_beast_peggle_title$;

do $assert_milestone_setup$
begin
  if public.bf_quest_milestone_target('wins:beast-peggle:solo',0) is distinct from 5
    or public.bf_quest_milestone_target('wins:beast-peggle:solo',1) is distinct from 10
    or public.bf_quest_milestone_target('wins:trophy_wars:solo',0) is distinct from 5
    or public.bf_quest_milestone_target('wins:trophy_wars:solo',1) is distinct from 10 then
    raise exception 'Beast Peggle or Trophy Wars milestone thresholds are incorrect';
  end if;
  if (select count(*) from public.bf_quest_minigame_modes
      where game='trophy_wars' and mode='solo')<>1 then
    raise exception 'Trophy Wars solo milestone mode must appear exactly once';
  end if;
end
$assert_milestone_setup$;

commit;
