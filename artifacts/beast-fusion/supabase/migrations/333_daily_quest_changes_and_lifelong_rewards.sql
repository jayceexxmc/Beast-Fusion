begin;

create table public.bf_quest_daily_rerolls (
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_start date not null,
  original_quest_id text not null references public.bf_quest_definitions(quest_id),
  replacement_quest_id text not null references public.bf_quest_definitions(quest_id),
  changed_at timestamptz not null default clock_timestamp(),
  primary key(user_id,period_start)
);
alter table public.bf_quest_daily_rerolls enable row level security;
revoke all on table public.bf_quest_daily_rerolls from public,anon,authenticated;

create table public.bf_quest_daily_completion_bonuses (
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_start date not null,
  claimed_at timestamptz not null default clock_timestamp(),
  primary key(user_id,period_start)
);
alter table public.bf_quest_daily_completion_bonuses enable row level security;
revoke all on table public.bf_quest_daily_completion_bonuses from public,anon,authenticated;

create or replace function public.bf_quest_progress(
  p_user uuid,p_kind text,p_dimension text,p_start timestamptz,p_end timestamptz
) returns bigint
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare amount bigint;
begin
  if p_kind='minigame_any' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user and e.event_kind='minigame_win'
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='minigame_game' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user and e.event_kind='minigame_win'
      and split_part(e.dimension,':',1)=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='minigame_mode' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user and e.event_kind='minigame_win'
      and e.dimension=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='card_rarity_gain' then
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user and e.event_kind='card_rarity_collected'
      and e.dimension=p_dimension
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='gladiator_correct' then
    select count(*) into amount from public.bf_gladiator_bets b
    where b.user_id=p_user and b.status='won'
      and (p_start is null or b.settled_at>=p_start)
      and (p_end is null or b.settled_at<p_end);
  elsif p_kind='gladiator_incorrect' then
    select count(*) into amount from public.bf_gladiator_bets b
    where b.user_id=p_user and b.status='lost'
      and (p_start is null or b.settled_at>=p_start)
      and (p_end is null or b.settled_at<p_end);
  elsif p_kind='animal_quiz_correct' then
    select count(*) into amount
    from public.bf_animal_quiz_questions q
    join public.bf_animal_quiz_runs r on r.id=q.run_id
    where r.user_id=p_user and q.is_correct is true and q.answered_at is not null
      and (p_start is null or q.answered_at>=p_start)
      and (p_end is null or q.answered_at<p_end);
  elsif p_kind='bible_trivia_correct' then
    select count(*) into amount from public.bf_bible_trivia_answers a
    where a.user_id=p_user and a.is_correct is true
      and (p_start is null or a.answered_at>=p_start)
      and (p_end is null or a.answered_at<p_end);
  elsif p_kind='devotional_complete' then
    select count(*) into amount from public.bf_devotional_completions c
    where c.user_id=p_user
      and (p_start is null or c.completed_at>=p_start)
      and (p_end is null or c.completed_at<p_end);
  elsif p_kind='bible_reading_minutes' then
    select coalesce(floor(b.reading_total_seconds/60),0)::bigint into amount
    from public.bf_bible_progress b where b.user_id=p_user;
  else
    select coalesce(sum(e.amount),0) into amount
    from public.bf_quest_events e
    where e.user_id=p_user
      and e.event_kind=case p_kind
        when 'coin_gain' then 'coins_gained'
        when 'card_gain' then 'cards_collected'
        when 'crate_purchase' then 'crates_purchased'
        when 'crate_open' then 'crates_opened'
        when 'fusion' then 'fusions_created'
        when 'quiz_streak' then 'animal_quiz_streak5'
        when 'bible_visit' then 'bible_visit'
        when 'spinner' then 'spinner_spin'
        when 'trophy_gain' then 'trophies_collected'
        else '' end
      and (p_start is null or e.occurred_at>=p_start)
      and (p_end is null or e.occurred_at<p_end);
  end if;
  return coalesce(amount,0);
end $$;
revoke all on function public.bf_quest_progress(uuid,text,text,timestamptz,timestamptz)
  from public,anon,authenticated;

create or replace function public.bf_quest_milestone_target(p_quest_id text,p_step integer)
returns integer
language plpgsql immutable set search_path=public,pg_temp as $$
begin
  if p_step<0 then return null;end if;
  if p_quest_id='cards_collected' then
    return 50+(p_step*50);
  elsif p_quest_id='trophies_collected' then
    return case when p_step=0 then 10 when p_step=1 then 25 when p_step=2 then 50
      when p_step=3 then 100 else 100+((p_step-3)*50) end;
  elsif p_quest_id in ('gladiator_correct_guesses','gladiator_incorrect_guesses')
    or left(p_quest_id,5)='wins:' then
    return case when p_step=0 then 10 when p_step=1 then 20 when p_step=2 then 40
      else 40+((p_step-2)*20) end;
  elsif p_quest_id='cards_rarity:common' then
    return 50+(p_step*50);
  elsif p_quest_id='cards_rarity:uncommon' then
    return case when p_step=0 then 25 when p_step=1 then 50 when p_step=2 then 100
      else 100+((p_step-2)*50) end;
  elsif p_quest_id='cards_rarity:rare' then
    return case when p_step=0 then 10 when p_step=1 then 25 when p_step=2 then 50
      when p_step=3 then 100 else 100+((p_step-3)*50) end;
  elsif p_quest_id='cards_rarity:epic' then
    return case when p_step=0 then 5 when p_step=1 then 10 when p_step=2 then 25
      when p_step=3 then 50 else 50+((p_step-3)*25) end;
  elsif p_quest_id='cards_rarity:legendary' then
    return case when p_step=0 then 3 when p_step=1 then 5 when p_step=2 then 10
      when p_step=3 then 20 else 20+((p_step-3)*10) end;
  elsif p_quest_id='cards_rarity:mythical' then
    return case when p_step=0 then 1 when p_step=1 then 3 when p_step=2 then 5
      when p_step=3 then 10 else 10+((p_step-3)*5) end;
  elsif p_quest_id in ('animal_quiz_correct_answers','bible_trivia_correct_answers') then
    return case when p_step=0 then 10 when p_step=1 then 25 when p_step=2 then 50
      when p_step=3 then 100 else 100+((p_step-3)*50) end;
  elsif p_quest_id='devotionals_completed' then
    return case when p_step=0 then 1 when p_step=1 then 5 when p_step=2 then 10
      when p_step=3 then 25 else 25+((p_step-3)*25) end;
  elsif p_quest_id='bible_reading_minutes' then
    return case when p_step=0 then 10 when p_step=1 then 30 when p_step=2 then 60
      else 60+((p_step-2)*60) end;
  end if;
  return null;
end $$;
revoke all on function public.bf_quest_milestone_target(text,integer)
  from public,anon,authenticated;

create or replace function public.bf_quest_milestone_fusion_cells(p_user uuid,p_quest_id text)
returns integer
language sql stable security definer set search_path=public,pg_temp as $$
  select case when ((count(*)+1)%3)=0 then 1 else 0 end
  from public.bf_quest_claims c
  where c.user_id=p_user and c.period='lifetime' and c.quest_id=p_quest_id
$$;
revoke all on function public.bf_quest_milestone_fusion_cells(uuid,text)
  from public,anon,authenticated;

create or replace function public.bf_quest_apply_lifetime_rewards(p_user uuid,p_quests jsonb)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  select coalesce(jsonb_agg(
    case when q.item->>'period'='lifetime' then
      q.item||jsonb_build_object('rewards',
        coalesce(q.item->'rewards','{}'::jsonb)||jsonb_build_object(
          'coins',500,
          'accountXp',500,
          'fusionCells',public.bf_quest_milestone_fusion_cells(p_user,q.item->>'id')
        ))
    else q.item end
    order by q.ordinal
  ),'[]'::jsonb)
  into result
  from jsonb_array_elements(coalesce(p_quests,'[]'::jsonb))
    with ordinality as q(item,ordinal);
  return result;
end $$;
revoke all on function public.bf_quest_apply_lifetime_rewards(uuid,jsonb)
  from public,anon,authenticated;

create or replace function public.bf_quest_engagement_lifelong_state(p_user uuid)
returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  with definitions(quest_id,title,description,progress_kind) as (
    values
      ('gladiator_correct_guesses'::text,'Predict Gladiator Pit winners'::text,
        'Correctly predict fights in the Gladiator Pit.'::text,'gladiator_correct'::text),
      ('gladiator_incorrect_guesses'::text,'Gladiator Pit guesses that miss'::text,
        'Keep track of unsuccessful fight predictions.'::text,'gladiator_incorrect'::text),
      ('animal_quiz_correct_answers'::text,'Animal Art Quiz answers'::text,
        'Answer animal art questions correctly.'::text,'animal_quiz_correct'::text),
      ('bible_trivia_correct_answers'::text,'Bible Trivia answers'::text,
        'Answer Bible Trivia questions correctly.'::text,'bible_trivia_correct'::text)
  ), goals as (
    select d.quest_id,d.title,d.description,
      public.bf_quest_progress(p_user,d.progress_kind,null,null,null) as progress,
      public.bf_quest_milestone_target(d.quest_id,claims.step) as target
    from definitions d
    cross join lateral (
      select count(*)::integer as step
      from public.bf_quest_claims c
      where c.user_id=p_user and c.period='lifetime' and c.quest_id=d.quest_id
    ) claims
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',g.quest_id,'period','lifetime','title',g.title,'description',g.description,
    'progress',g.progress,'target',g.target,'completed',g.progress>=g.target,'claimed',false,
    'rewards',jsonb_build_object('coins',500,'accountXp',500,'randomCrates',1,
      'fusionCells',public.bf_quest_milestone_fusion_cells(p_user,g.quest_id))
  ) order by g.quest_id),'[]'::jsonb)
  from goals g
$$;
revoke all on function public.bf_quest_engagement_lifelong_state(uuid)
  from public,anon,authenticated;

do $patch_quest_state$
declare
  definition text;
  updated_definition text;
  old_assignment text:=$old$
  insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
  select uid,'daily',game_date,ranked.quest_id
  from (
    select d.quest_id,row_number() over(order by md5(uid::text||':'||game_date::text||':'||d.quest_id)) as rank
    from public.bf_quest_definitions d where d.period='daily'
  ) ranked where ranked.rank<=3
  on conflict do nothing;
$old$;
  new_assignment text:=$new$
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
$new$;
  old_return text:=$old$return coalesce(regular,'[]'::jsonb)||coalesce(lifelong,'[]'::jsonb)||public.bf_quest_extended_lifelong_state(uid);$old$;
  new_return text:=$new$return public.bf_quest_apply_lifetime_rewards(uid,
    coalesce(regular,'[]'::jsonb)||coalesce(lifelong,'[]'::jsonb)
      ||public.bf_quest_extended_lifelong_state(uid)
      ||public.bf_quest_engagement_lifelong_state(uid));$new$;
begin
  definition:=pg_get_functiondef('public.bf_quest_state()'::regprocedure);
  updated_definition:=replace(definition,old_assignment,new_assignment);
  if updated_definition=definition then
    raise exception 'Could not update the daily quest assignment initializer';
  end if;
  definition:=updated_definition;
  updated_definition:=replace(definition,old_return,new_return);
  if updated_definition=definition then
    raise exception 'Could not update the quest board state response';
  end if;
  execute updated_definition;
end
$patch_quest_state$;

create or replace function public.bf_quest_daily_change_available()
returns boolean
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();today date:=(clock_timestamp() at time zone 'America/New_York')::date;
begin
  if uid is null then raise exception 'Sign in to view daily quest changes';end if;
  return not exists(
    select 1 from public.bf_quest_daily_rerolls r
    where r.user_id=uid and r.period_start=today
  );
end $$;
revoke all on function public.bf_quest_daily_change_available() from public,anon;
grant execute on function public.bf_quest_daily_change_available() to authenticated;

create or replace function public.bf_quest_reroll_daily(p_quest_id text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  day_start timestamptz;
  day_end timestamptz;
  quest public.bf_quest_definitions;
  replacement_id text;
  progress_value bigint;
begin
  if uid is null then raise exception 'Sign in to change a daily quest';end if;
  day_start:=today::timestamp at time zone 'America/New_York';
  day_end:=(today+1)::timestamp at time zone 'America/New_York';
  perform pg_advisory_xact_lock(hashtextextended('quest-daily-board:'||uid::text||':'||today::text,0));
  perform public.bf_quest_state();

  if exists(select 1 from public.bf_quest_daily_rerolls r
    where r.user_id=uid and r.period_start=today) then
    return jsonb_build_object('changed',false);
  end if;
  if not exists(select 1 from public.bf_quest_assignments a
    where a.user_id=uid and a.period='daily' and a.period_start=today and a.quest_id=p_quest_id) then
    raise exception 'That daily quest is no longer on your board';
  end if;
  select * into quest from public.bf_quest_definitions d
    where d.quest_id=p_quest_id and d.period='daily';
  if not found then raise exception 'This daily quest is no longer available';end if;
  if exists(select 1 from public.bf_quest_claims c
    where c.user_id=uid and c.period='daily' and c.period_start=today and c.quest_id=p_quest_id) then
    raise exception 'A claimed quest cannot be changed';
  end if;
  progress_value:=public.bf_quest_progress(uid,quest.progress_kind,quest.dimension,day_start,day_end);
  if progress_value>=quest.target then raise exception 'A completed quest cannot be changed';end if;

  select d.quest_id into replacement_id
  from public.bf_quest_definitions d
  where d.period='daily' and d.quest_id<>p_quest_id
    and not exists(select 1 from public.bf_quest_assignments a
      where a.user_id=uid and a.period='daily' and a.period_start=today and a.quest_id=d.quest_id)
    and public.bf_quest_progress(uid,d.progress_kind,d.dimension,day_start,day_end)<d.target
  order by random()
  limit 1;
  if replacement_id is null then raise exception 'No unfinished daily quest is available to replace it';end if;

  insert into public.bf_quest_daily_rerolls(user_id,period_start,original_quest_id,replacement_quest_id)
  values(uid,today,p_quest_id,replacement_id);
  update public.bf_quest_assignments
    set quest_id=replacement_id,assigned_at=clock_timestamp()
    where user_id=uid and period='daily' and period_start=today and quest_id=p_quest_id;
  return jsonb_build_object('changed',true,'replacement_quest_id',replacement_id);
end $$;
revoke all on function public.bf_quest_reroll_daily(text) from public,anon;
grant execute on function public.bf_quest_reroll_daily(text) to authenticated;

create or replace function public.bf_quest_claim(p_quest_id text,p_period text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  game_date date:=(clock_timestamp() at time zone 'America/New_York')::date;
  week_date date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  v_period_start date;
  range_start timestamptz;
  range_end timestamptz;
  quest public.bf_quest_definitions;
  target_value integer;
  step_value integer:=0;
  progress_value bigint;
  reward_coins integer;
  reward_xp integer;
  reward_mythic_plus integer:=0;
  reward_random_crates integer:=0;
  reward_fusion_cells integer:=0;
  daily_completion_fusion_cell integer:=0;
  dimension_value text;
  crate_key_value text;
  receipt jsonb;
  candidate public.bf_card_variants;
  base_card public.cards;
  variant_json jsonb;
  card_json jsonb;
  variant_reward jsonb;
begin
  if uid is null then raise exception 'Sign in to claim quests';end if;
  if p_period in ('daily','weekly') then
    select * into quest from public.bf_quest_definitions where quest_id=p_quest_id and period=p_period;
    if not found then raise exception 'This quest is no longer available';end if;
    if p_period='daily' then
      v_period_start:=game_date;
      range_start:=game_date::timestamp at time zone 'America/New_York';
      range_end:=(game_date+1)::timestamp at time zone 'America/New_York';
      perform pg_advisory_xact_lock(hashtextextended('quest-daily-board:'||uid::text||':'||v_period_start::text,0));
    else
      v_period_start:=week_date;
      range_start:=week_date::timestamp at time zone 'America/New_York';
      range_end:=(week_date+7)::timestamp at time zone 'America/New_York';
    end if;
    if not exists(select 1 from public.bf_quest_assignments a where a.user_id=uid and a.period=p_period
      and a.period_start=v_period_start and a.quest_id=p_quest_id) then
      raise exception 'This quest is not on your board';
    end if;
    target_value:=quest.target;
    progress_value:=public.bf_quest_progress(uid,quest.progress_kind,quest.dimension,range_start,range_end);
    reward_coins:=quest.reward_coins;
    reward_xp:=quest.reward_xp;
    reward_mythic_plus:=quest.reward_mythic_plus;
    reward_random_crates:=quest.reward_random_crates;
    reward_fusion_cells:=quest.reward_fusion_cells;
  elsif p_period='lifetime' then
    if p_quest_id not in (
      'cards_collected','trophies_collected','devotionals_completed','bible_reading_minutes',
      'gladiator_correct_guesses','gladiator_incorrect_guesses',
      'animal_quiz_correct_answers','bible_trivia_correct_answers'
    ) and left(p_quest_id,5)<>'wins:' and left(p_quest_id,13)<>'cards_rarity:' then
      raise exception 'This lifelong quest is not available';
    end if;
    if left(p_quest_id,5)='wins:' then
      dimension_value:=split_part(p_quest_id,':',2)||':'||split_part(p_quest_id,':',3);
      if split_part(dimension_value,':',1)='' or split_part(dimension_value,':',2)='' or not exists(
        select 1 from public.bf_quest_minigame_modes m where m.game||':'||m.mode=dimension_value
        union
        select 1 from public.bf_minigame_records r where r.game||':'||r.mode=dimension_value
      ) then raise exception 'This lifelong game quest is not available';end if;
    end if;
    v_period_start:=date '0001-01-01';
    perform pg_advisory_xact_lock(hashtextextended('quest-lifetime:'||uid::text||':'||p_quest_id,0));
    select count(*)::integer into step_value from public.bf_quest_claims c
      where c.user_id=uid and c.period='lifetime' and c.quest_id=p_quest_id;
    target_value:=public.bf_quest_milestone_target(p_quest_id,step_value);
    if target_value is null then raise exception 'This lifelong quest is not available';end if;
    if p_quest_id='cards_collected' then
      progress_value:=public.bf_quest_progress(uid,'card_gain',null,null,null);
    elsif p_quest_id='trophies_collected' then
      progress_value:=public.bf_quest_progress(uid,'trophy_gain',null,null,null);
    elsif left(p_quest_id,13)='cards_rarity:' then
      progress_value:=public.bf_quest_progress(uid,'card_rarity_gain',split_part(p_quest_id,':',2),null,null);
    elsif p_quest_id='devotionals_completed' then
      progress_value:=public.bf_quest_progress(uid,'devotional_complete',null,null,null);
    elsif p_quest_id='bible_reading_minutes' then
      progress_value:=public.bf_quest_progress(uid,'bible_reading_minutes',null,null,null);
    elsif p_quest_id='gladiator_correct_guesses' then
      progress_value:=public.bf_quest_progress(uid,'gladiator_correct',null,null,null);
    elsif p_quest_id='gladiator_incorrect_guesses' then
      progress_value:=public.bf_quest_progress(uid,'gladiator_incorrect',null,null,null);
    elsif p_quest_id='animal_quiz_correct_answers' then
      progress_value:=public.bf_quest_progress(uid,'animal_quiz_correct',null,null,null);
    elsif p_quest_id='bible_trivia_correct_answers' then
      progress_value:=public.bf_quest_progress(uid,'bible_trivia_correct',null,null,null);
    else
      progress_value:=public.bf_quest_progress(uid,'minigame_mode',dimension_value,null,null);
    end if;
    reward_coins:=500;
    reward_xp:=500;
    reward_random_crates:=1;
    reward_fusion_cells:=case when (step_value+1)%3=0 then 1 else 0 end;
  else
    raise exception 'Choose a daily, weekly, or lifelong quest';
  end if;
  if progress_value<target_value then raise exception 'Complete the quest before claiming its reward';end if;

  perform pg_advisory_xact_lock(hashtextextended(
    'quest-claim:'||uid::text||':'||p_period||':'||p_quest_id||':'||target_value::text,0));
  insert into public.bf_quest_claims(user_id,period,period_start,quest_id,milestone_target,reward_receipt)
  values(uid,p_period,v_period_start,p_quest_id,target_value,'{}'::jsonb)
  on conflict do nothing;
  if not found then raise exception 'This quest reward was already claimed';end if;

  if p_period='daily' and (
    select count(*) from public.bf_quest_claims c
    where c.user_id=uid and c.period='daily' and c.period_start=v_period_start
  )>=3 then
    insert into public.bf_quest_daily_completion_bonuses(user_id,period_start)
    values(uid,v_period_start) on conflict do nothing;
    if found then
      daily_completion_fusion_cell:=1;
      reward_fusion_cells:=reward_fusion_cells+1;
    end if;
  end if;

  if reward_random_crates>0 then
    select key into crate_key_value from public.bf_crate_types where enabled and key<>'mythic_plus'
      order by random() limit 1;
    if crate_key_value is null then raise exception 'No crate is available for this reward';end if;
    insert into public.bf_crate_inventory(user_id,crate_key,quantity)
    values(uid,crate_key_value,reward_random_crates)
    on conflict(user_id,crate_key) do update set quantity=public.bf_crate_inventory.quantity+excluded.quantity,
      updated_at=clock_timestamp();
  end if;
  if reward_mythic_plus>0 then
    insert into public.bf_ranked_inventory(user_id,mythic_plus)
    values(uid,reward_mythic_plus)
    on conflict(user_id) do update set mythic_plus=public.bf_ranked_inventory.mythic_plus+excluded.mythic_plus;
  end if;
  if reward_fusion_cells>0 then
    insert into public.bf_care_wallets(user_id,fusion_cells) values(uid,reward_fusion_cells)
    on conflict(user_id) do update set fusion_cells=public.bf_care_wallets.fusion_cells+excluded.fusion_cells;
  end if;
  perform public.bf_credit_coins(uid,
    'quest:'||p_period||':'||v_period_start::text||':'||p_quest_id||':'||target_value::text,
    'quest',reward_coins,jsonb_build_object('period',p_period,'quest_id',p_quest_id,'target',target_value));
  update public.profiles set total_xp=total_xp+reward_xp,
    level=public.level_for_xp(total_xp+reward_xp) where id=uid;

  if p_period='lifetime' and (step_value+1)%5=0 then
    select v.* into candidate
    from public.bf_crate_variant_pool pool
    join public.bf_card_variants v on v.id=pool.id
    where not exists (
      select 1 from public.bf_variant_ownership o
      where o.user_id=uid and o.variant_id=v.id
    )
      and public.bf_variant_parent(v.parent_identity) is not null
      and (v.parent_identity like 'animal:%' or exists(
        select 1 from public.cards existing where existing.discovery_identity=v.parent_identity
      ))
      and not coalesce(v.exclusive,false)
      and v.raid_event_id is null
      and v.room_raid_template_id is null
      and not coalesce(v.ranked_prize,false)
    order by random()
    limit 1
    for update of v skip locked;

    if candidate.id is null then
      insert into public.bf_ranked_inventory(user_id,variant_tokens)
      values(uid,1)
      on conflict(user_id) do update
        set variant_tokens=public.bf_ranked_inventory.variant_tokens+1;
      variant_reward:=jsonb_build_object('kind','variant_token','quantity',1);
    else
      base_card:=public.bf_ranked_base_card(uid,candidate.parent_identity);
      if candidate.discovered_at is null then
        update public.bf_card_variants
        set founder_id=uid,
            founder_username=(select p.username from public.profiles p where p.id=uid),
            discovered_at=clock_timestamp()
        where id=candidate.id and discovered_at is null;
      end if;
      perform public.bf_variant_add_copies(uid,candidate.id,1);
      variant_json:=public.bf_variant_info(candidate.id);
      card_json:=to_jsonb(base_card)||jsonb_build_object(
        'name',coalesce(base_card.shared_name,base_card.name)||' · '||candidate.label,
        'variant_id',candidate.id,
        'variant_label',candidate.label,
        'shared_image_path',candidate.image_path
      );
      variant_reward:=jsonb_build_object(
        'kind','variant','variant',variant_json,'card',card_json
      );
    end if;
  end if;
  receipt:=jsonb_build_object('quest_id',p_quest_id,
    'period',p_period,'progress',progress_value,
    'target',target_value,'coins',reward_coins,'account_xp',reward_xp,
    'mythic_plus_crates',reward_mythic_plus,'random_crate',crate_key_value,
    'fusion_cells',reward_fusion_cells,
    'daily_completion_fusion_cell',daily_completion_fusion_cell);

  if variant_reward is not null then
    receipt:=receipt||jsonb_build_object('variant_reward',variant_reward);
  end if;
  update public.bf_quest_claims c set reward_receipt=receipt
   where c.user_id=uid and c.period=p_period and c.period_start=v_period_start and c.quest_id=p_quest_id
     and milestone_target=target_value;
  return receipt;
end $$;
revoke all on function public.bf_quest_claim(text,text) from public,anon;
grant execute on function public.bf_quest_claim(text,text) to authenticated;

notify pgrst,'reload schema';
commit;
