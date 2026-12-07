begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $patch_quest_timeout_resilience$
declare
  state_definition text;
  updated_state_definition text;
  claim_definition text;
  updated_claim_definition text;
  reroll_definition text;
  updated_reroll_definition text;
  old_daily_assignments text := $old_daily$
  insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
  select uid,'daily',game_date,ranked.quest_id
  from (
    select d.quest_id,row_number() over(
      order by md5(uid::text||':'||game_date::text||':'||d.quest_id)
    ) as rank
    from public.bf_quest_definitions d
    where d.period='daily'
      and not exists(
        select 1 from public.bf_quest_assignments assigned
        where assigned.user_id=uid and assigned.period='daily'
          and assigned.period_start=game_date and assigned.quest_id=d.quest_id
      )
      and not exists(
        select 1 from public.bf_quest_daily_rerolls reroll
        where reroll.user_id=uid and reroll.period_start=game_date
          and reroll.original_quest_id=d.quest_id
      )
  ) ranked
  where ranked.rank<=greatest(0,3-(
    select count(*)::integer from public.bf_quest_assignments assigned
    where assigned.user_id=uid and assigned.period='daily' and assigned.period_start=game_date
  ))
  on conflict do nothing;
$old_daily$;
  new_daily_assignments text := $new_daily$
  if (select count(*) from public.bf_quest_assignments assigned
      where assigned.user_id=uid and assigned.period='daily' and assigned.period_start=game_date)<3 then
    insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
    select uid,'daily',game_date,ranked.quest_id
    from (
      select d.quest_id,row_number() over(
        order by md5(uid::text||':'||game_date::text||':'||d.quest_id)
      ) as rank
      from public.bf_quest_definitions d
      where d.period='daily'
        and not exists(
          select 1 from public.bf_quest_assignments assigned
          where assigned.user_id=uid and assigned.period='daily'
            and assigned.period_start=game_date and assigned.quest_id=d.quest_id
        )
        and not exists(
          select 1 from public.bf_quest_daily_rerolls reroll
          where reroll.user_id=uid and reroll.period_start=game_date
            and reroll.original_quest_id=d.quest_id
        )
    ) ranked
    where ranked.rank<=greatest(0,3-(
      select count(*)::integer from public.bf_quest_assignments assigned
      where assigned.user_id=uid and assigned.period='daily' and assigned.period_start=game_date
    ))
    on conflict do nothing;
  end if;
$new_daily$;
  old_weekly_assignments text := $old_weekly$
  insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
  select uid,'weekly',week_date,ranked.quest_id
  from (
    select d.quest_id,row_number() over(order by md5(uid::text||':'||week_date::text||':'||d.quest_id)) as rank
    from public.bf_quest_definitions d where d.period='weekly'
  ) ranked where ranked.rank=1
  on conflict do nothing;
$old_weekly$;
  new_weekly_assignments text := $new_weekly$
  if not exists(
    select 1 from public.bf_quest_assignments assigned
    where assigned.user_id=uid and assigned.period='weekly' and assigned.period_start=week_date
  ) then
    insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
    select uid,'weekly',week_date,ranked.quest_id
    from (
      select d.quest_id,row_number() over(order by md5(uid::text||':'||week_date::text||':'||d.quest_id)) as rank
      from public.bf_quest_definitions d where d.period='weekly'
    ) ranked where ranked.rank=1
    on conflict do nothing;
  end if;
$new_weekly$;
  old_regular_quests text := $old_regular$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.quest_id,'period',d.period,'title',d.title,'description',d.description,
    'progress',public.bf_quest_progress(uid,d.progress_kind,d.dimension,
      case when d.period='daily' then day_start else week_start end,
      case when d.period='daily' then day_start+interval '1 day' else week_start+interval '7 days' end),
    'target',d.target,
    'completed',public.bf_quest_progress(uid,d.progress_kind,d.dimension,
      case when d.period='daily' then day_start else week_start end,
      case when d.period='daily' then day_start+interval '1 day' else week_start+interval '7 days' end)>=d.target,
    'claimed',exists(select 1 from public.bf_quest_claims c where c.user_id=uid and c.period=d.period
      and c.period_start=a.period_start and c.quest_id=d.quest_id and c.milestone_target=d.target),
    'rewards',jsonb_build_object('coins',d.reward_coins,'accountXp',d.reward_xp,
      'mythicPlusCrates',d.reward_mythic_plus,'randomCrates',d.reward_random_crates,'fusionCells',d.reward_fusion_cells)
  ) order by case d.period when 'daily' then 1 else 2 end,d.sort_order),'[]'::jsonb)
    into regular
  from public.bf_quest_assignments a join public.bf_quest_definitions d on d.quest_id=a.quest_id
  where a.user_id=uid and (
    (a.period='daily' and a.period_start=game_date)
    or (a.period='weekly' and a.period_start=week_date)
  );
$old_regular$;
  new_regular_quests text := $new_regular$
  with current_regular as materialized (
    select a.period_start,d.quest_id,d.period,d.title,d.description,d.target,d.sort_order,
      d.reward_coins,d.reward_xp,d.reward_mythic_plus,d.reward_random_crates,d.reward_fusion_cells,
      public.bf_quest_progress(uid,d.progress_kind,d.dimension,
        case when d.period='daily' then day_start else week_start end,
        case when d.period='daily' then day_start+interval '1 day' else week_start+interval '7 days' end) as progress,
      exists(select 1 from public.bf_quest_claims c where c.user_id=uid and c.period=d.period
        and c.period_start=a.period_start and c.quest_id=d.quest_id and c.milestone_target=d.target) as claimed
    from public.bf_quest_assignments a
    join public.bf_quest_definitions d on d.quest_id=a.quest_id
    where a.user_id=uid and (
      (a.period='daily' and a.period_start=game_date)
      or (a.period='weekly' and a.period_start=week_date)
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.quest_id,'period',d.period,'title',d.title,'description',d.description,
    'progress',d.progress,'target',d.target,'completed',d.progress>=d.target,'claimed',d.claimed,
    'rewards',jsonb_build_object('coins',d.reward_coins,'accountXp',d.reward_xp,
      'mythicPlusCrates',d.reward_mythic_plus,'randomCrates',d.reward_random_crates,'fusionCells',d.reward_fusion_cells)
  ) order by case d.period when 'daily' then 1 else 2 end,d.sort_order),'[]'::jsonb)
    into regular
  from current_regular d;
$new_regular$;
  old_daily_claim_lock text := $old_claim_lock$
      perform pg_advisory_xact_lock(hashtextextended('quest-daily-board:'||uid::text||':'||v_period_start::text,0));
$old_claim_lock$;
  new_daily_claim_lock text := $new_claim_lock$
      perform 1
      from public.bf_quest_assignments a
      where a.user_id=uid and a.period=p_period
        and a.period_start=v_period_start and a.quest_id=p_quest_id
      for update;
      if not found then raise exception 'This quest is not on your board';end if;
$new_claim_lock$;
  old_duplicate_claim text := $old_duplicate$
  if not found then raise exception 'This quest reward was already claimed';end if;
$old_duplicate$;
  new_duplicate_claim text := $new_duplicate$
  if not found then
    if p_period in ('daily','weekly') then
      select c.reward_receipt into receipt
      from public.bf_quest_claims c
      where c.user_id=uid and c.period=p_period and c.period_start=v_period_start
        and c.quest_id=p_quest_id and c.milestone_target=target_value;
      if receipt is not null and receipt<>'{}'::jsonb then
        return receipt;
      end if;
    end if;
    raise exception 'This quest reward was already claimed';
  end if;
$new_duplicate$;
  old_reroll_assignment_check text := $old_reroll$
  if not exists(select 1 from public.bf_quest_assignments a
    where a.user_id=uid and a.period='daily' and a.period_start=today and a.quest_id=p_quest_id) then
    raise exception 'That daily quest is no longer on your board';
  end if;
$old_reroll$;
  new_reroll_assignment_check text := $new_reroll$
  perform 1 from public.bf_quest_assignments a
    where a.user_id=uid and a.period='daily' and a.period_start=today and a.quest_id=p_quest_id
    for update;
  if not found then
    raise exception 'That daily quest is no longer on your board';
  end if;
$new_reroll$;
begin
  select pg_get_functiondef('public.bf_quest_state()'::regprocedure) into state_definition;
  select pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure) into claim_definition;
  select pg_get_functiondef('public.bf_quest_reroll_daily(text)'::regprocedure) into reroll_definition;

  if position('current_regular as materialized' in state_definition)>0
    and position('quest-daily-board:' in claim_definition)=0
    and position('return receipt;' in claim_definition)>0
    and position('for update' in reroll_definition)>0 then
    return;
  end if;

  updated_state_definition:=replace(state_definition,old_daily_assignments,new_daily_assignments);
  if updated_state_definition=state_definition then
    raise exception 'Could not locate the current daily quest assignment initializer';
  end if;
  state_definition:=updated_state_definition;

  updated_state_definition:=replace(state_definition,old_weekly_assignments,new_weekly_assignments);
  if updated_state_definition=state_definition then
    raise exception 'Could not locate the current weekly quest assignment initializer';
  end if;
  state_definition:=updated_state_definition;

  updated_state_definition:=replace(state_definition,old_regular_quests,new_regular_quests);
  if updated_state_definition=state_definition then
    raise exception 'Could not locate the regular quest progress query';
  end if;
  execute updated_state_definition;

  updated_claim_definition:=replace(claim_definition,old_daily_claim_lock,new_daily_claim_lock);
  if updated_claim_definition=claim_definition then
    raise exception 'Could not locate the daily claim board lock';
  end if;
  claim_definition:=updated_claim_definition;

  updated_claim_definition:=replace(claim_definition,old_duplicate_claim,new_duplicate_claim);
  if updated_claim_definition=claim_definition then
    raise exception 'Could not locate the duplicate claim response';
  end if;
  execute updated_claim_definition;

  updated_reroll_definition:=replace(reroll_definition,old_reroll_assignment_check,new_reroll_assignment_check);
  if updated_reroll_definition=reroll_definition then
    raise exception 'Could not locate the daily reroll assignment check';
  end if;
  execute updated_reroll_definition;

  if position('current_regular as materialized' in pg_get_functiondef('public.bf_quest_state()'::regprocedure))=0
    or position('quest-daily-board:' in pg_get_functiondef('public.bf_quest_claim(text,text)'::regprocedure))>0
    or position('for update' in pg_get_functiondef('public.bf_quest_reroll_daily(text)'::regprocedure))=0 then
    raise exception 'Quest timeout resilience changes did not install completely';
  end if;
end
$patch_quest_timeout_resilience$;

notify pgrst,'reload schema';
commit;
