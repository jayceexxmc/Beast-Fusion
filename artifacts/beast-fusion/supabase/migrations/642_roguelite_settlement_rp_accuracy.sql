begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_old_result text:= $old_result$
  select rogue_points into rp_after from public.bf_complex_roguelite_runs where id=r.id;
  points_earned:=greatest(0,rp_after-rp_before);
  if points_earned>0 then summary:=summary||' +'||points_earned::text||' RP.'; end if;
  update public.bf_complex_roguelite_runs set last_result=jsonb_build_object(
    'outcome',case when won then 'win' else 'loss' end,'points_earned',points_earned,
    'streak',case when won then r.streak+1 else 0 end,'summary',summary,'auto_retry',auto_retry
  ),updated_at=clock_timestamp() where id=r.id;
$old_result$;
  v_new_result text:= $new_result$
  if (won and not b.optional_boss) or (not won and next_status='complete' and not b.optional_boss) then
    event_result:=public.bf_roguelite_roll_event(r.id,b.id);
  end if;
  select coalesce(sum(amount),0)::integer into points_earned
  from public.bf_complex_roguelite_rp_events
  where run_id=r.id and (
    event_key like 'turn:'||p_match::text||':%'
    or event_key in (
      'margin:'||p_match::text,
      'relic-win:'||p_match::text,
      'event:'||b.id::text,
      'event-fallback:'||b.id::text,
      'event-magnet:'||b.id::text,
      'lucky-clover:'||b.id::text
    )
  );
  if points_earned>0 then summary:=summary||' +'||points_earned::text||' RP.'; end if;
  update public.bf_complex_roguelite_runs set last_result=jsonb_build_object(
    'outcome',case when won then 'win' else 'loss' end,'points_earned',points_earned,
    'streak',case when won then r.streak+1 else 0 end,'summary',summary,'auto_retry',auto_retry
  ),updated_at=clock_timestamp() where id=r.id;
$new_result$;
  v_old_event text:= $old_event$
  if (won and not b.optional_boss) or (not won and next_status='complete' and not b.optional_boss) then
    event_result:=public.bf_roguelite_roll_event(r.id,b.id);
  end if;
$old_event$;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The live Roguelite settlement function was not found.';
  end if;
  if strpos(v_definition,v_new_result)=0 then
    if strpos(v_definition,v_old_event)=0 then
      raise exception 'The expected post-settlement event block was not found; refusing to patch a changed function.';
    end if;
    v_definition:=replace(v_definition,v_old_event,'');
    if strpos(v_definition,v_old_result)=0 then
      raise exception 'The expected RP result block was not found; refusing to patch a changed function.';
    end if;
    v_definition:=replace(v_definition,v_old_result,v_new_result);
  end if;
  execute v_definition;
end
$migration$;

with latest_battle as (
  select distinct on (battle.run_id)
    battle.run_id,
    battle.id as battle_id,
    battle.match_id
  from public.bf_complex_roguelite_battles battle
  join public.bf_complex_matches match on match.id=battle.match_id
  where battle.settled_at is not null
    and match.status='complete'
  order by battle.run_id,battle.settled_at desc,battle.created_at desc
), battle_totals as (
  select latest.run_id,
    coalesce(sum(event.amount),0)::integer as total_rp
  from latest_battle latest
  left join public.bf_complex_roguelite_rp_events event
    on event.run_id=latest.run_id and (
      event.event_key like 'turn:'||latest.match_id::text||':%'
      or event.event_key in (
        'margin:'||latest.match_id::text,
        'relic-win:'||latest.match_id::text,
        'event:'||latest.battle_id::text,
        'event-fallback:'||latest.battle_id::text,
        'event-magnet:'||latest.battle_id::text,
        'lucky-clover:'||latest.battle_id::text
      )
    )
  group by latest.run_id
)
update public.bf_complex_roguelite_runs run
set last_result=jsonb_set(
  jsonb_set(run.last_result,'{points_earned}',to_jsonb(total.total_rp),true),
  '{summary}',
  to_jsonb(
    case when total.total_rp>0
      then regexp_replace(coalesce(run.last_result->>'summary',''),' \+[0-9]+ RP[.]$','')
        ||' +'||total.total_rp::text||' RP.'
      else regexp_replace(coalesce(run.last_result->>'summary',''),' \+[0-9]+ RP[.]$','')
    end
  ),
  true
),
updated_at=clock_timestamp()
from battle_totals total
where run.id=total.run_id
  and run.last_result->>'outcome' in ('win','loss')
  and coalesce((run.last_result->>'points_earned')::integer,-1)<>total.total_rp;

commit;
