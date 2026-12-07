begin;

create table public.bf_peggle_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active','closed')),
  current_streak integer not null default 0 check (current_streak >= 0),
  run_score bigint not null default 0 check (run_score >= 0),
  level_number integer not null default 1 check (level_number > 0),
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz
);
create unique index bf_peggle_one_active_run
  on public.bf_peggle_runs(user_id) where status='active';
create index bf_peggle_runs_user_recent
  on public.bf_peggle_runs(user_id,created_at desc);

create table public.bf_peggle_levels (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.bf_peggle_runs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id text not null check (length(request_id) between 8 and 100),
  level_number integer not null check (level_number > 0),
  seed text not null check (length(seed) between 8 and 100),
  card_reward jsonb,
  card_claimed boolean not null default false,
  cleared_peg_ids integer[] not null default '{}'::integer[],
  score integer not null default 0 check (score >= 0),
  balls_remaining integer not null default 10 check (balls_remaining between 0 and 20),
  orange_remaining integer not null default 12 check (orange_remaining between 0 and 12),
  preview_ready boolean not null default false,
  bucket_phase double precision not null default 0,
  status text not null default 'active' check (status in ('active','won','lost','resigned')),
  version integer not null default 1 check (version > 0),
  receipt jsonb,
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  unique (user_id,request_id),
  unique (run_id,level_number),
  check (not card_claimed or card_reward is not null),
  check ((status='active')=(ended_at is null))
);
create index bf_peggle_levels_user_finished
  on public.bf_peggle_levels(user_id,ended_at desc) where ended_at is not null;
create index bf_peggle_levels_weekly_score
  on public.bf_peggle_levels(ended_at desc,score desc) where ended_at is not null;

create table public.bf_peggle_records (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  best_streak integer not null default 0 check (best_streak >= 0),
  total_wins integer not null default 0 check (total_wins >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

create table public.bf_peggle_shots (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  level_id uuid not null references public.bf_peggle_levels(id) on delete cascade,
  request_id text not null check (length(request_id) between 8 and 100),
  version integer not null check (version > 0),
  angle double precision not null check (angle between -1.2 and 1.2),
  response jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id,request_id)
);
create index bf_peggle_shots_level on public.bf_peggle_shots(level_id,id);

create table public.bf_peggle_weekly_entries (
  week_start date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  position integer not null check (position between 1 and 100),
  score integer not null check (score >= 0),
  level_id uuid not null references public.bf_peggle_levels(id) on delete cascade,
  achieved_at timestamptz not null,
  primary key (week_start,user_id),
  unique (week_start,position)
);
alter table public.bf_peggle_runs enable row level security;
alter table public.bf_peggle_levels enable row level security;
alter table public.bf_peggle_records enable row level security;
alter table public.bf_peggle_shots enable row level security;
alter table public.bf_peggle_weekly_entries enable row level security;
revoke all on public.bf_peggle_runs,public.bf_peggle_levels,public.bf_peggle_records,
  public.bf_peggle_shots,public.bf_peggle_weekly_entries from public,anon,authenticated;
grant all on public.bf_peggle_runs,public.bf_peggle_levels,public.bf_peggle_records,
  public.bf_peggle_shots,public.bf_peggle_weekly_entries to service_role;

create function public.bf_peggle_state(p_user uuid)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  l public.bf_peggle_levels;
  r public.bf_peggle_runs;
  rec public.bf_peggle_records;
  week date:=public.bf_ranked_week_start(clock_timestamp());
  level_json jsonb;
  board_json jsonb;
  best_score integer;
  refreshed timestamptz;
begin
  if p_user is null or not exists(select 1 from public.profiles where id=p_user) then
    raise exception 'Finish account setup before playing Beast Peggle';
  end if;
  select * into l from public.bf_peggle_levels
    where user_id=p_user order by started_at desc,id desc limit 1;
  if l.id is not null then
    select * into r from public.bf_peggle_runs where id=l.run_id;
    level_json:=jsonb_build_object(
      'id',l.id,'run_id',l.run_id,'level_number',l.level_number,
      'streak',coalesce(r.current_streak,0),'run_score',coalesce(r.run_score,0),
      'score',l.score,'balls_remaining',l.balls_remaining,'orange_remaining',l.orange_remaining,
      'preview_ready',l.preview_ready,'status',l.status,'version',l.version,
      'bucket_phase',l.bucket_phase,'seed',l.seed,'cleared_peg_ids',l.cleared_peg_ids,
      'card_reward',l.card_reward,'card_claimed',l.card_claimed,'started_at',l.started_at
    );
  end if;
  select * into rec from public.bf_peggle_records where user_id=p_user;
  select coalesce(jsonb_agg(jsonb_build_object(
    'rank',e.position,'username',coalesce(nullif(p.username,''),'Explorer'),'score',e.score
  ) order by e.position),'[]'::jsonb)
  into board_json
  from public.bf_peggle_weekly_entries e
  join public.profiles p on p.id=e.user_id
  where e.week_start=week;
  select max(score)::integer into best_score
    from public.bf_peggle_levels
    where user_id=p_user and ended_at >= (week::timestamp at time zone 'America/New_York')
      and ended_at < ((week+7)::timestamp at time zone 'America/New_York');
  select refreshed_at into refreshed
    from public.bf_weekly_leaderboard_refresh_state where singleton;
  return jsonb_build_object(
    'level',level_json,
    'best_streak',coalesce(rec.best_streak,0),
    'total_wins',coalesce(rec.total_wins,0),
    'weekly_start',week,
    'weekly_best_score',best_score,
    'weekly_board_as_of',refreshed,
    'weekly_board',coalesce(board_json,'[]'::jsonb)
  );
end
$$;

create function public.bf_peggle_start(p_user uuid,p_request text,p_action text,p_seed text)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  existing public.bf_peggle_levels;
  current_level public.bf_peggle_levels;
  current_run public.bf_peggle_runs;
  run_id_value uuid;
  level_number_value integer;
  selected_card uuid;
  card_reward_value jsonb;
begin
  if p_user is null or p_request is null or length(p_request) not between 8 and 100
    or p_seed is null or length(p_seed) not between 8 and 100
    or p_action not in ('play','play_again','new_puzzle','continue') then
    raise exception 'Invalid Beast Peggle start request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user::text,0));
  if not exists(select 1 from public.profiles where id=p_user) then
    raise exception 'Finish account setup before playing Beast Peggle';
  end if;
  select * into existing from public.bf_peggle_levels where user_id=p_user and request_id=p_request;
  if existing.id is not null then return public.bf_peggle_state(p_user); end if;

  select * into current_level from public.bf_peggle_levels
    where user_id=p_user order by started_at desc,id desc limit 1 for update;
  if current_level.id is not null then
    select * into current_run from public.bf_peggle_runs where id=current_level.run_id for update;
  end if;

  if p_action='play' and current_level.status='active' then
    return public.bf_peggle_state(p_user);
  elsif p_action='continue' then
    if current_level.id is null or current_level.status<>'won'
      or current_run.id is null or current_run.status<>'active' then
      raise exception 'Conflict: Continue is available after winning a level';
    end if;
    run_id_value:=current_run.id;
    level_number_value:=current_level.level_number+1;
    update public.bf_peggle_runs set level_number=level_number_value where id=run_id_value;
  else
    if p_action='play_again' and current_level.status='active' then
      raise exception 'Conflict: Use New Puzzle to resign the active level';
    end if;
    if current_level.id is not null and current_level.status='active' then
      update public.bf_peggle_levels set status='resigned',ended_at=clock_timestamp(),
        version=version+1 where id=current_level.id;
    end if;
    if current_run.id is not null and current_run.status='active' then
      update public.bf_peggle_runs set status='closed',ended_at=clock_timestamp()
        where id=current_run.id;
    end if;
    insert into public.bf_peggle_runs(user_id,status,current_streak,run_score,level_number)
      values(p_user,'active',0,0,1) returning id into run_id_value;
    level_number_value:=1;
  end if;

  if random()<0.05 then
    select a.id into selected_card
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where not coalesce(d.retired,false)
      and not coalesce(d.exclusive,false)
      and not exists(
        select 1 from public.cards c
        where c.owner_id=p_user and c.source_catalog_id=a.id and c.copies>=99
      )
      and not exists(
        select 1 from public.cards c
        join public.bf_card_grades g on g.card_id=c.id and g.owner_id=p_user
        where c.owner_id=p_user and c.source_catalog_id=a.id
      )
    order by random()
    limit 1;
    if selected_card is not null then
      card_reward_value:=public.bf_room_raid_animal_card_reward(
        jsonb_build_object('catalog_card_id',selected_card::text)
      );
    end if;
  end if;

  insert into public.bf_peggle_levels(
    run_id,user_id,request_id,level_number,seed,card_reward,balls_remaining,orange_remaining
  ) values (
    run_id_value,p_user,p_request,level_number_value,p_seed,card_reward_value,
    10,12
  );
  return public.bf_peggle_state(p_user);
end
$$;

create function public.bf_peggle_shot_lookup(p_user uuid,p_level_id uuid,p_request text)
returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select response from public.bf_peggle_shots
  where user_id=p_user and level_id=p_level_id and request_id=p_request
  limit 1
$$;

create function public.bf_peggle_apply_shot(
  p_user uuid,p_level_id uuid,p_request text,p_version integer,p_angle double precision,p_result jsonb
)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  l public.bf_peggle_levels;
  r public.bf_peggle_runs;
  prior jsonb;
  cleared_now integer[];
  cleared_all integer[];
  card_claim jsonb;
  card_awarded jsonb;
  response_value jsonb;
  new_streak integer;
  bonus integer;
  coin_reward integer;
  xp_reward integer;
  before_level integer;
  after_level integer;
  new_total integer;
  shot_score integer;
  balls integer;
  orange integer;
  state_name text;
  card_hit boolean;
begin
  if p_user is null or p_level_id is null or p_request is null
    or length(p_request) not between 8 and 100 or p_version<1
    or p_angle not between -1.2 and 1.2 or jsonb_typeof(p_result) is distinct from 'object' then
    raise exception 'Invalid Beast Peggle shot';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user::text,0));
  select response into prior from public.bf_peggle_shots
    where user_id=p_user and request_id=p_request;
  if prior is not null then
    if exists(select 1 from public.bf_peggle_shots where user_id=p_user and request_id=p_request and level_id<>p_level_id) then
      raise exception 'Conflict: This request was already used for another shot';
    end if;
    return prior;
  end if;
  select * into l from public.bf_peggle_levels
    where id=p_level_id and user_id=p_user for update;
  if l.id is null then raise exception 'Beast Peggle level not found'; end if;
  if l.status<>'active' or l.version<>p_version then
    raise exception 'Conflict: The level changed on another device';
  end if;

  if jsonb_typeof(p_result->'cleared_peg_ids') is distinct from 'array'
    or jsonb_typeof(p_result->'path') is distinct from 'array'
    or jsonb_typeof(p_result->'hits') is distinct from 'array' then
    raise exception 'Invalid simulated shot result';
  end if;
  select coalesce(array_agg(distinct value::integer order by value::integer),'{}'::integer[])
    into cleared_now
    from jsonb_array_elements_text(p_result->'cleared_peg_ids') as item(value);
  if exists(select 1 from unnest(cleared_now) id where id<1 or id>56)
    or cardinality(cleared_now)>56 then raise exception 'Invalid peg hit list'; end if;
  shot_score:=coalesce((p_result->>'score_delta')::integer,-1);
  balls:=coalesce((p_result->>'balls_remaining')::integer,-1);
  orange:=coalesce((p_result->>'orange_remaining')::integer,-1);
  state_name:=p_result->>'status';
  if shot_score<0 or shot_score>1000000 or balls<0 or balls>20
    or balls>l.balls_remaining or orange<0 or orange>l.orange_remaining
    or state_name not in ('active','won','lost')
    or (state_name='won' and orange<>0)
    or (state_name='lost' and (orange=0 or balls<>0))
    or (state_name='active' and balls=0) then
    raise exception 'Invalid shot outcome';
  end if;
  if jsonb_typeof(p_result->'preview_ready') is distinct from 'boolean'
    or jsonb_typeof(p_result->'bucket_caught') is distinct from 'boolean'
    or jsonb_typeof(p_result->'extra_ball_awarded') is distinct from 'boolean'
    or jsonb_typeof(p_result->'card_hit') is distinct from 'boolean' then
    raise exception 'Invalid shot effects';
  end if;
  select array_agg(distinct peg_id order by peg_id) into cleared_all
    from unnest(l.cleared_peg_ids||cleared_now) peg_id;
  card_hit:=(p_result->>'card_hit')::boolean and l.card_reward is not null and not l.card_claimed;
  if card_hit then
    if exists(
      select 1 from public.cards c
      join public.bf_card_grades g on g.card_id=c.id and g.owner_id=p_user
      where c.owner_id=p_user and c.source_catalog_id=(l.card_reward->>'catalog_card_id')::uuid
    ) then
      card_awarded:=null;
    else
      card_claim:=public.bf_room_raid_award_animal_card(p_user,l.card_reward);
      card_awarded:=l.card_reward->'catalog_card';
    end if;
  end if;

  update public.bf_peggle_levels
  set cleared_peg_ids=coalesce(cleared_all,'{}'::integer[]),
      score=score+shot_score,
      balls_remaining=balls,
      orange_remaining=orange,
      preview_ready=(p_result->>'preview_ready')::boolean,
      bucket_phase=mod((p_result->>'bucket_phase')::double precision,6.283185307179586),
      card_claimed=card_claimed or card_hit,
      status=state_name,
      version=version+1,
      ended_at=case when state_name='active' then null else clock_timestamp() end
  where id=l.id returning * into l;
  update public.bf_peggle_runs
  set run_score=run_score+shot_score,level_number=l.level_number
  where id=l.run_id returning * into r;

  if l.status='won' then
    new_streak:=r.current_streak+1;
    bonus:=r.current_streak*10;
    coin_reward:=200+bonus;
    xp_reward:=200+bonus;
    select level,total_xp+xp_reward into before_level,new_total
      from public.profiles where id=p_user for update;
    if not found then raise exception 'Player profile is unavailable'; end if;
    after_level:=public.level_for_xp(new_total);
    update public.profiles set total_xp=new_total,level=after_level where id=p_user;
    perform public.bf_credit_coins(
      p_user,'beast-peggle-level:'||l.id::text,'minigame',coin_reward,
      jsonb_build_object('game','beastpeggle','level',l.level_number,
        'account_xp',xp_reward,'streak',new_streak,'streak_bonus',bonus)
    );
    update public.bf_peggle_runs
      set current_streak=new_streak,status='active',ended_at=null
      where id=l.run_id returning * into r;
    insert into public.bf_peggle_records(user_id,best_streak,total_wins)
      values(p_user,new_streak,1)
      on conflict(user_id) do update set
        best_streak=greatest(public.bf_peggle_records.best_streak,excluded.best_streak),
        total_wins=public.bf_peggle_records.total_wins+1,
        updated_at=clock_timestamp();
    perform public.bf_award_minigame_daily_first_win(p_user,'beastpeggle',l.id,clock_timestamp());
    update public.bf_peggle_levels
      set receipt=jsonb_build_object('coins',coin_reward,'account_xp',xp_reward,
        'streak_bonus',bonus,'streak',new_streak)
      where id=l.id returning * into l;
  elsif l.status='lost' then
    update public.bf_peggle_runs set status='closed',ended_at=clock_timestamp()
      where id=l.run_id returning * into r;
  end if;

  response_value:=jsonb_build_object(
    'state',public.bf_peggle_state(p_user),
    'shot',jsonb_build_object(
      'path',p_result->'path','hits',p_result->'hits',
      'wall_bounces',coalesce((p_result->>'wall_bounces')::integer,0),
      'score_delta',shot_score,
      'bucket_caught',(p_result->>'bucket_caught')::boolean,
      'extra_ball_awarded',(p_result->>'extra_ball_awarded')::boolean,
      'card_awarded',card_awarded,
      'reward',l.receipt
    )
  );
  insert into public.bf_peggle_shots(user_id,level_id,request_id,version,angle,response)
    values(p_user,l.id,p_request,p_version,p_angle,response_value);
  return response_value;
end
$$;

create function public.bf_peggle_weekly_refresh()
returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  week date:=public.bf_ranked_week_start(clock_timestamp());
  changed integer:=0;
begin
  delete from public.bf_peggle_weekly_entries where week_start=week;
  with best as (
    select distinct on (l.user_id) l.user_id,l.id level_id,l.score,l.ended_at
    from public.bf_peggle_levels l
    where l.status in ('won','lost','resigned')
      and l.ended_at >= (week::timestamp at time zone 'America/New_York')
      and l.ended_at < ((week+7)::timestamp at time zone 'America/New_York')
    order by l.user_id,l.score desc,l.ended_at asc,l.id
  ), ranked as (
    select b.*,row_number() over(order by b.score desc,b.ended_at asc,b.user_id)::integer position
    from best b
  )
  insert into public.bf_peggle_weekly_entries(week_start,user_id,position,score,level_id,achieved_at)
    select week,user_id,position,score,level_id,ended_at
    from ranked where position<=100;
  get diagnostics changed=row_count;
  return changed;
end
$$;

do $patch$
declare definition text;needle text;replacement text;
begin
  definition:=pg_get_functiondef('public.bf_weekly_leaderboards_refresh(boolean)'::regprocedure);
  needle:='update public.bf_weekly_leaderboard_refresh_state set refreshed_at=clock_timestamp() where singleton;';
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected weekly leaderboard refresh definition; Beast Peggle was not registered';
  end if;
  replacement:='perform public.bf_peggle_weekly_refresh();'||chr(10)||' '||needle;
  definition:=replace(definition,needle,replacement);
  execute definition;
end
$patch$;

revoke all on function public.bf_peggle_state(uuid),public.bf_peggle_start(uuid,text,text,text),
  public.bf_peggle_shot_lookup(uuid,uuid,text),
  public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb),
  public.bf_peggle_weekly_refresh()
  from public,anon,authenticated;
grant execute on function public.bf_peggle_state(uuid),public.bf_peggle_start(uuid,text,text,text),
  public.bf_peggle_shot_lookup(uuid,uuid,text),
  public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)
  to service_role;
notify pgrst,'reload schema';
select public.bf_peggle_weekly_refresh();
commit;
