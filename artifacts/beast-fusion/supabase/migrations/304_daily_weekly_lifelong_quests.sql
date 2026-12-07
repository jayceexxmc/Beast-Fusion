begin;

alter table public.bf_coin_events drop constraint bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
  check (kind = any(array[
    'match','level','hourly','daily','crate','minigame','care','admin','paid_store',
    'bible','market','trade','supporter','raffle','trophy_purchase','quest'
  ]::text[]));

create table public.bf_quest_definitions (
  quest_id text primary key,
  period text not null check (period in ('daily','weekly')),
  title text not null,
  description text not null,
  progress_kind text not null check (progress_kind in (
    'minigame_any','minigame_game','coin_gain','card_gain','crate_purchase',
    'crate_open','fusion','quiz_streak','bible_visit','spinner'
  )),
  dimension text,
  target integer not null check (target > 0),
  reward_coins integer not null check (reward_coins >= 0),
  reward_xp integer not null check (reward_xp >= 0),
  reward_mythic_plus integer not null default 0 check (reward_mythic_plus >= 0),
  reward_random_crates integer not null default 0 check (reward_random_crates >= 0),
  reward_fusion_cells integer not null default 0 check (reward_fusion_cells >= 0),
  sort_order integer not null
);

insert into public.bf_quest_definitions
  (quest_id,period,title,description,progress_kind,dimension,target,reward_coins,reward_xp,sort_order)
values
  ('daily_win_minigame','daily','Win a minigame','Win one minigame match.','minigame_any',null,1,1000,500,1),
  ('daily_win_connect_four','daily','Win Connect Four','Win a Connect Four match.','minigame_game','connect_four',1,1000,500,2),
  ('daily_win_chess','daily','Win Chess','Win a Chess match.','minigame_game','chess',1,1000,500,3),
  ('daily_win_checkers','daily','Win Checkers','Win a Checkers match.','minigame_game','checkers',1,1000,500,4),
  ('daily_buy_crate','daily','Buy a crate','Add a crate to your inventory.','crate_purchase',null,1,1000,500,5),
  ('daily_open_crate','daily','Open a crate','Open one crate from your inventory.','crate_open',null,1,1000,500,6),
  ('daily_quiz_streak','daily','Answer five in a row','Get five Animal Art Quiz answers correct in a row.','quiz_streak',null,1,1000,500,7),
  ('daily_visit_bible','daily','Visit the Bible Hub','Open the Bible Hub.','bible_visit',null,1,1000,500,8),
  ('daily_spinner','daily','Spin the Daily Spinner','Claim a Daily Spinner reward.','spinner',null,1,1000,500,9),
  ('daily_collect_cards','daily','Collect three cards','Add three card copies to your collection.','card_gain',null,3,1000,500,10),
  ('daily_gain_coins','daily','Earn 1,000 coins','Earn 1,000 coins from game rewards and activities.','coin_gain',null,1000,1000,500,11),
  ('daily_fuse','daily','Create a fusion','Create one fusion in the Fusion Lab.','fusion',null,1,1000,500,12),
  ('weekly_win_minigames','weekly','Win 30 minigames','Win 30 minigame matches this week.','minigame_any',null,30,10000,2000,1),
  ('weekly_gain_coins','weekly','Earn 10,000 coins','Earn 10,000 coins from game rewards and activities this week.','coin_gain',null,10000,10000,2000,2),
  ('weekly_collect_cards','weekly','Collect 100 cards','Add 100 card copies to your collection this week.','card_gain',null,100,10000,2000,3),
  ('weekly_open_crates','weekly','Open 50 crates','Open 50 crates from your inventory this week.','crate_open',null,50,10000,2000,4),
  ('weekly_create_fusions','weekly','Create three fusions','Create three fusions in the Fusion Lab this week.','fusion',null,3,10000,2000,5);
update public.bf_quest_definitions
set reward_mythic_plus=1,reward_fusion_cells=3
where period='weekly';

create table public.bf_quest_assignments (
  user_id uuid not null references public.profiles(id) on delete cascade,
  period text not null check (period in ('daily','weekly')),
  period_start date not null,
  quest_id text not null references public.bf_quest_definitions(quest_id),
  assigned_at timestamptz not null default clock_timestamp(),
  primary key(user_id,period,period_start,quest_id)
);

create table public.bf_quest_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  period text not null check (period in ('daily','weekly','lifetime')),
  period_start date not null,
  quest_id text not null,
  milestone_target integer not null check (milestone_target > 0),
  reward_receipt jsonb not null,
  claimed_at timestamptz not null default clock_timestamp(),
  primary key(user_id,period,period_start,quest_id,milestone_target)
);

create table public.bf_quest_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_key text not null,
  event_kind text not null check (event_kind in (
    'minigame_win','coins_gained','cards_collected','crates_purchased','crates_opened',
    'fusions_created','animal_quiz_streak5','bible_visit','spinner_spin','trophies_collected'
  )),
  dimension text not null default '',
  amount integer not null check (amount > 0),
  occurred_at timestamptz not null,
  unique(user_id,event_key)
);
create index bf_quest_events_user_time on public.bf_quest_events(user_id,occurred_at);
create index bf_quest_events_user_kind_time on public.bf_quest_events(user_id,event_kind,occurred_at);

create table public.bf_quest_bible_visits (
  user_id uuid not null references public.profiles(id) on delete cascade,
  visit_date date not null,
  visited_at timestamptz not null default clock_timestamp(),
  primary key(user_id,visit_date)
);

create table public.bf_quest_minigame_modes (
  game text not null,
  mode text not null,
  primary key(game,mode)
);
insert into public.bf_quest_minigame_modes(game,mode) values
  ('youknow','solo'),('youknow','teams'),('youknow','royale'),
  ('blackjack','dealer'),
  ('chess','easy'),('chess','normal'),('chess','hard'),
  ('checkers','easy'),('checkers','normal'),('checkers','hard'),
  ('beastdoku','easiest'),('beastdoku','easy'),('beastdoku','normal'),('beastdoku','hard'),
  ('connect_four','easy'),('connect_four','normal'),('connect_four','hard');

alter table public.bf_quest_definitions enable row level security;
alter table public.bf_quest_assignments enable row level security;
alter table public.bf_quest_claims enable row level security;
alter table public.bf_quest_events enable row level security;
alter table public.bf_quest_bible_visits enable row level security;
alter table public.bf_quest_minigame_modes enable row level security;
revoke all on public.bf_quest_definitions,public.bf_quest_assignments,public.bf_quest_claims,
  public.bf_quest_events,public.bf_quest_bible_visits,public.bf_quest_minigame_modes
  from public,anon,authenticated;

create function public.bf_quest_record_event(
  p_user uuid,p_event_key text,p_event_kind text,p_dimension text,p_amount integer,p_occurred_at timestamptz
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_user is null or p_event_key is null or p_event_kind is null or p_amount is null or p_amount<=0 then return;end if;
  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
  values(p_user,p_event_key,p_event_kind,coalesce(p_dimension,''),p_amount,coalesce(p_occurred_at,clock_timestamp()))
  on conflict(user_id,event_key) do nothing;
end $$;
revoke all on function public.bf_quest_record_event(uuid,text,text,text,integer,timestamptz) from public,anon,authenticated;

create function public.bf_quest_capture_minigame() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.bf_quest_minigame_modes(game,mode) values(new.game,new.mode) on conflict do nothing;
  if new.outcome='win' then
    perform public.bf_quest_record_event(new.user_id,'minigame-win:'||new.game||':'||new.match_id::text,
      'minigame_win',new.game||':'||new.mode,1,new.completed_at);
  end if;
  return new;
end $$;
create trigger bf_quest_capture_minigame_result after insert on public.bf_minigame_records
  for each row execute function public.bf_quest_capture_minigame();

create function public.bf_quest_capture_coin_gain() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.amount>0 and new.kind<>'quest' then
    perform public.bf_quest_record_event(new.user_id,'coin-event:'||new.id::text,'coins_gained',
      new.kind,new.amount,new.created_at);
  end if;
  return new;
end $$;
create trigger bf_quest_capture_coin_events after insert on public.bf_coin_events
  for each row execute function public.bf_quest_capture_coin_gain();

create function public.bf_quest_capture_crate_purchase() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.bf_quest_record_event(new.user_id,'crate-purchase:'||new.request_id::text,'crates_purchased',
    new.crate_key,greatest(1,new.quantity+coalesce(new.bonus_quantity,0)),new.created_at);
  return new;
end $$;
create trigger bf_quest_capture_crate_purchases after insert on public.bf_crate_inventory_purchases
  for each row execute function public.bf_quest_capture_crate_purchase();

create function public.bf_quest_capture_crate_open() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.bf_quest_record_event(new.user_id,'crate-open:'||new.request_id::text||':'||new.crate_key,
    'crates_opened',new.crate_key,new.quantity,new.created_at);
  return new;
end $$;
create trigger bf_quest_capture_crate_opens after insert on public.bf_crate_inventory_opens
  for each row execute function public.bf_quest_capture_crate_open();

create function public.bf_quest_capture_card_changes() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare gained integer;
begin
  if tg_op='INSERT' then
    gained:=greatest(coalesce(new.copies,0),0);
  else
    gained:=greatest(coalesce(new.copies,0)-coalesce(old.copies,0),0);
  end if;
  if gained>0 then
    perform public.bf_quest_record_event(new.owner_id,'card-copy:'||gen_random_uuid()::text,
      'cards_collected',new.category,gained,clock_timestamp());
  end if;
  if tg_op='INSERT' and new.category='Fusion'
    and jsonb_typeof(new.recipe->'parents')='array' then
    perform public.bf_quest_record_event(new.owner_id,'fusion-created:'||new.id::text,
      'fusions_created','fusion_lab',1,clock_timestamp());
  end if;
  return new;
end $$;
create trigger bf_quest_capture_new_cards after insert on public.cards
  for each row execute function public.bf_quest_capture_card_changes();
create trigger bf_quest_capture_card_copy_increases after update of copies on public.cards
  for each row execute function public.bf_quest_capture_card_changes();

create function public.bf_quest_capture_spinner_claim() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.bf_quest_record_event(new.user_id,'daily-spinner:'||new.request_id::text,
    'spinner_spin','daily_spinner',1,new.claimed_at);
  return new;
end $$;
create trigger bf_quest_capture_daily_spinner after insert on public.bf_daily_spinner_claims
  for each row execute function public.bf_quest_capture_spinner_claim();

create function public.bf_quest_capture_animal_quiz_streak() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare consecutive integer;
begin
  if new.is_correct is distinct from true or new.answered_at is null then return new;end if;
  select count(*) into consecutive from public.bf_animal_quiz_questions
   where run_id=new.run_id and is_correct=true and ordinal between new.ordinal-4 and new.ordinal;
  if consecutive=5 then
    perform public.bf_quest_record_event(
      (select user_id from public.bf_animal_quiz_runs where id=new.run_id),
      'animal-quiz-streak5:'||new.run_id::text,'animal_quiz_streak5','animal_art_quiz',1,new.answered_at);
  end if;
  return new;
end $$;
create trigger bf_quest_capture_animal_quiz_streak after update of is_correct on public.bf_animal_quiz_questions
  for each row execute function public.bf_quest_capture_animal_quiz_streak();

create function public.bf_quest_capture_trophy_changes() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare before_count integer:=0;after_count integer;gained integer;
begin
  if tg_op='UPDATE' then
    before_count:=coalesce(old.quantity,0)+coalesce(old.invaluable_quantity,0)+coalesce(old.monochrome_quantity,0);
  end if;
  after_count:=coalesce(new.quantity,0)+coalesce(new.invaluable_quantity,0)+coalesce(new.monochrome_quantity,0);
  gained:=greatest(0,after_count-before_count);
  if gained>0 then
    perform public.bf_quest_record_event(new.user_id,'trophy-copy:'||gen_random_uuid()::text,
      'trophies_collected','all',gained,clock_timestamp());
  end if;
  return new;
end $$;
create trigger bf_quest_capture_new_trophies after insert on public.bf_player_trophies
  for each row execute function public.bf_quest_capture_trophy_changes();
create trigger bf_quest_capture_trophy_increases after update of quantity,invaluable_quantity,monochrome_quantity
  on public.bf_player_trophies for each row execute function public.bf_quest_capture_trophy_changes();

create function public.bf_quest_visit_bible() returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();game_date date:=(clock_timestamp() at time zone 'America/New_York')::date;
begin
  if uid is null then raise exception 'Sign in to record your Bible Hub visit';end if;
  insert into public.bf_quest_bible_visits(user_id,visit_date) values(uid,game_date)
  on conflict(user_id,visit_date) do nothing;
  if found then
    perform public.bf_quest_record_event(uid,'bible-visit:'||game_date::text,'bible_visit','bible_hub',1,clock_timestamp());
  end if;
end $$;
revoke all on function public.bf_quest_visit_bible() from public,anon;
grant execute on function public.bf_quest_visit_bible() to authenticated;

create function public.bf_quest_progress(
  p_user uuid,p_kind text,p_dimension text,p_start timestamptz,p_end timestamptz
) returns bigint
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare amount bigint;
begin
  if p_kind='minigame_any' then
    select coalesce(sum(e.amount),0) into amount from public.bf_quest_events e
     where e.user_id=p_user and e.event_kind='minigame_win'
       and (p_start is null or e.occurred_at>=p_start) and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='minigame_game' then
    select coalesce(sum(e.amount),0) into amount from public.bf_quest_events e
     where e.user_id=p_user and e.event_kind='minigame_win' and split_part(e.dimension,':',1)=p_dimension
       and (p_start is null or e.occurred_at>=p_start) and (p_end is null or e.occurred_at<p_end);
  elsif p_kind='minigame_mode' then
    select coalesce(sum(e.amount),0) into amount from public.bf_quest_events e
     where e.user_id=p_user and e.event_kind='minigame_win' and e.dimension=p_dimension
       and (p_start is null or e.occurred_at>=p_start) and (p_end is null or e.occurred_at<p_end);
  else
    select coalesce(sum(e.amount),0) into amount from public.bf_quest_events e
     where e.user_id=p_user and e.event_kind=case p_kind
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
       and (p_start is null or e.occurred_at>=p_start) and (p_end is null or e.occurred_at<p_end);
  end if;
  return coalesce(amount,0);
end $$;
revoke all on function public.bf_quest_progress(uuid,text,text,timestamptz,timestamptz) from public,anon,authenticated;

create function public.bf_quest_milestone_target(p_quest_id text,p_step integer) returns integer
language plpgsql immutable set search_path=public,pg_temp as $$
begin
  if p_step<0 then return null;end if;
  if p_quest_id='cards_collected' then
    return case when p_step=0 then 50 when p_step=1 then 100 when p_step=2 then 150 else 150+(p_step-2)*50 end;
  elsif p_quest_id='trophies_collected' then
    return case when p_step=0 then 10 when p_step=1 then 25 when p_step=2 then 50 when p_step=3 then 100 else 100+(p_step-3)*50 end;
  elsif left(p_quest_id,5)='wins:' then
    return case when p_step=0 then 10 when p_step=1 then 20 when p_step=2 then 40 else 40+(p_step-2)*20 end;
  end if;
  return null;
end $$;
revoke all on function public.bf_quest_milestone_target(text,integer) from public,anon,authenticated;

create function public.bf_quest_state() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  game_date date:=(clock_timestamp() at time zone 'America/New_York')::date;
  week_date date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  day_start timestamptz;
  week_start timestamptz;
  regular jsonb;
  lifelong jsonb;
begin
  if uid is null then raise exception 'Sign in to view quests';end if;
  day_start:=game_date::timestamp at time zone 'America/New_York';
  week_start:=week_date::timestamp at time zone 'America/New_York';

  insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
  select uid,'daily',game_date,ranked.quest_id
  from (
    select d.quest_id,row_number() over(order by md5(uid::text||':'||game_date::text||':'||d.quest_id)) as rank
    from public.bf_quest_definitions d where d.period='daily'
  ) ranked where ranked.rank<=3
  on conflict do nothing;

  insert into public.bf_quest_assignments(user_id,period,period_start,quest_id)
  select uid,'weekly',week_date,ranked.quest_id
  from (
    select d.quest_id,row_number() over(order by md5(uid::text||':'||week_date::text||':'||d.quest_id)) as rank
    from public.bf_quest_definitions d where d.period='weekly'
  ) ranked where ranked.rank=1
  on conflict do nothing;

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

  with modes as (
    select game,mode from public.bf_quest_minigame_modes
    union
    select distinct game,mode from public.bf_minigame_records
  ), goals as (
    select 'wins:'||m.game||':'||m.mode as id,
      'Win '||replace(m.mode,'_',' ')||' '||case m.game
        when 'youknow' then 'YouKnow games'
        when 'blackjack' then 'Blackjack games'
        when 'chess' then 'Chess games'
        when 'checkers' then 'Checkers games'
        when 'beastdoku' then 'Beastdoku puzzles'
        when 'connect_four' then 'Connect Four games'
        when 'animalquiz' then 'Animal Art Quiz runs'
        else initcap(replace(m.game,'_',' '))||' games' end as title,
      'Keep winning in this mode to reach the next milestone.'::text as description,
      public.bf_quest_progress(uid,'minigame_mode',m.game||':'||m.mode,null,null) as progress,
      public.bf_quest_milestone_target('wins:'||m.game||':'||m.mode,
        (select count(*)::integer from public.bf_quest_claims c where c.user_id=uid and c.period='lifetime'
          and c.quest_id='wins:'||m.game||':'||m.mode)) as target,
      (select count(*)::integer from public.bf_quest_claims c where c.user_id=uid and c.period='lifetime'
        and c.quest_id='wins:'||m.game||':'||m.mode) as step
    from modes m
  ), collection_goals as (
    select 'cards_collected'::text as id,'Collect cards'::text as title,
      'Add card copies to your collection to reach the next milestone.'::text as description,
      public.bf_quest_progress(uid,'card_gain',null,null,null) as progress,
      public.bf_quest_milestone_target('cards_collected',
        (select count(*)::integer from public.bf_quest_claims c where c.user_id=uid and c.period='lifetime' and c.quest_id='cards_collected')) as target,
      (select count(*)::integer from public.bf_quest_claims c where c.user_id=uid and c.period='lifetime' and c.quest_id='cards_collected') as step
    union all
    select 'trophies_collected','Collect trophies',
      'Add trophies to your collection to reach the next milestone.',
      public.bf_quest_progress(uid,'trophy_gain',null,null,null),
      public.bf_quest_milestone_target('trophies_collected',
        (select count(*)::integer from public.bf_quest_claims c where c.user_id=uid and c.period='lifetime' and c.quest_id='trophies_collected')),
      (select count(*)::integer from public.bf_quest_claims c where c.user_id=uid and c.period='lifetime' and c.quest_id='trophies_collected')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'period','lifetime','title',title,'description',description,'progress',progress,
    'target',target,'completed',progress>=target,'claimed',false,
    'rewards',jsonb_build_object('coins',1000,'accountXp',1000,'randomCrates',1,'fusionCells',1)
  ) order by case when id='cards_collected' then 1 when id='trophies_collected' then 2 else 3 end,title),'[]'::jsonb)
  into lifelong
  from (
    select id,title,description,progress,target from goals
    union all
    select id,title,description,progress,target from collection_goals
  ) q;

  return coalesce(regular,'[]'::jsonb)||coalesce(lifelong,'[]'::jsonb);
end $$;
revoke all on function public.bf_quest_state() from public,anon;
grant execute on function public.bf_quest_state() to authenticated;

create function public.bf_quest_claim(p_quest_id text,p_period text) returns jsonb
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
  dimension_value text;
  crate_key_value text;
  receipt jsonb;
begin
  if uid is null then raise exception 'Sign in to claim quests';end if;
  if p_period in ('daily','weekly') then
    select * into quest from public.bf_quest_definitions where quest_id=p_quest_id and period=p_period;
    if not found then raise exception 'This quest is no longer available';end if;
    if p_period='daily' then
      v_period_start:=game_date;
      range_start:=game_date::timestamp at time zone 'America/New_York';
      range_end:=(game_date+1)::timestamp at time zone 'America/New_York';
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
    if p_quest_id not in ('cards_collected','trophies_collected') and left(p_quest_id,5)<>'wins:' then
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
    else
      progress_value:=public.bf_quest_progress(uid,'minigame_mode',dimension_value,null,null);
    end if;
    reward_coins:=1000;
    reward_xp:=1000;
    reward_random_crates:=1;
    reward_fusion_cells:=1;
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
  receipt:=jsonb_build_object('quest_id',p_quest_id,'period',p_period,'progress',progress_value,
    'target',target_value,'coins',reward_coins,'account_xp',reward_xp,
    'mythic_plus_crates',reward_mythic_plus,'random_crate',crate_key_value,'fusion_cells',reward_fusion_cells);
  update public.bf_quest_claims c set reward_receipt=receipt
   where c.user_id=uid and c.period=p_period and c.period_start=v_period_start and c.quest_id=p_quest_id
     and milestone_target=target_value;
  return receipt;
end $$;
revoke all on function public.bf_quest_claim(text,text) from public,anon;
grant execute on function public.bf_quest_claim(text,text) to authenticated;

notify pgrst,'reload schema';
commit;
