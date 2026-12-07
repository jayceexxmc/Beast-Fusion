begin;

create table public.bf_trophy_wars_matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  status text not null default 'active' check (status in ('active','completed')),
  state jsonb not null,
  payout jsonb,
  forfeited boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  unique (user_id,request_id)
);
create unique index bf_trophy_wars_one_active_match
  on public.bf_trophy_wars_matches(user_id) where status='active';

create table public.bf_trophy_wars_action_receipts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  match_id uuid not null references public.bf_trophy_wars_matches(id) on delete cascade,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id,request_id)
);

create table public.bf_trophy_wars_gems (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

create table public.bf_trophy_wars_gem_events (
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_key text not null,
  amount integer not null check (amount > 0),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id,event_key)
);

create table public.bf_trophy_wars_trophy_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  trophy_id uuid not null references public.bf_trophy_catalog(id),
  wins integer not null default 0 check (wins >= 0),
  gold_unlocked_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id,trophy_id)
);

create table public.bf_trophy_wars_weekly_scores (
  week_start date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  wins integer not null default 0,
  knockouts integer not null default 0,
  base_hits integer not null default 0,
  score bigint not null default 0,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (week_start,user_id)
);
create index bf_trophy_wars_weekly_rank on public.bf_trophy_wars_weekly_scores(week_start,score desc,wins desc);

create table public.bf_trophy_wars_teams (
  user_id uuid not null references public.profiles(id) on delete cascade,
  slot smallint not null check (slot between 1 and 5),
  name text not null check (length(trim(name)) between 1 and 36),
  roster jsonb not null check (jsonb_typeof(roster)='array' and jsonb_array_length(roster)=6),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,slot)
);

alter table public.bf_trophy_wars_matches enable row level security;
alter table public.bf_trophy_wars_action_receipts enable row level security;
alter table public.bf_trophy_wars_gems enable row level security;
alter table public.bf_trophy_wars_gem_events enable row level security;
alter table public.bf_trophy_wars_trophy_progress enable row level security;
alter table public.bf_trophy_wars_weekly_scores enable row level security;
alter table public.bf_trophy_wars_teams enable row level security;
revoke all on public.bf_trophy_wars_matches,public.bf_trophy_wars_action_receipts,
  public.bf_trophy_wars_gems,public.bf_trophy_wars_gem_events,
  public.bf_trophy_wars_trophy_progress,public.bf_trophy_wars_weekly_scores,public.bf_trophy_wars_teams
  from public,anon,authenticated;

create or replace function public.bf_trophy_wars_class_rules(p_class text)
returns jsonb language sql immutable set search_path=public,pg_temp as $$
  select case p_class
    when 'defender' then jsonb_build_object('label','Defender','max_per_team',1,'movement',1,'hits',2,
      'spinner',jsonb_build_object('hit',20,'miss',50,'protect',20,'counter',10))
    when 'leaper' then jsonb_build_object('label','Leaper','max_per_team',2,'movement',2,'hits',1,
      'spinner',jsonb_build_object('hit',25,'miss',40,'protect',25,'counter',10))
    when 'all_rounder' then jsonb_build_object('label','All Rounder','max_per_team',3,'movement',1,'hits',1,
      'spinner',jsonb_build_object('hit',30,'miss',30,'protect',20,'counter',20))
    when 'exploder' then jsonb_build_object('label','Exploder','max_per_team',1,'movement',1,'hits',1,
      'spinner',jsonb_build_object('hit',0,'miss',100,'protect',0,'counter',0))
    when 'ranger' then jsonb_build_object('label','Ranger','max_per_team',1,'movement',1,'hits',1,
      'spinner',jsonb_build_object('hit',40,'miss',40,'protect',10,'counter',10))
    when 'offenser' then jsonb_build_object('label','Offenser','max_per_team',2,'movement',1,'hits',1,
      'spinner',jsonb_build_object('hit',50,'miss',35,'protect',0,'counter',15))
    else null
  end
$$;

create or replace function public.bf_trophy_wars_adjacent(p_a text,p_b text)
returns boolean language sql immutable set search_path=public,pg_temp as $$
  select case
    when p_a !~ '^r[0-6]c[0-2]$' or p_b !~ '^r[0-6]c[0-2]$' or p_a=p_b then false
    else (
      (substring(p_a from '^r([0-6])c[0-2]$')::integer=substring(p_b from '^r([0-6])c[0-2]$')::integer
        and abs(substring(p_a from '^r[0-6]c([0-2])$')::integer-substring(p_b from '^r[0-6]c([0-2])$')::integer)=1)
      or
      (abs(substring(p_a from '^r([0-6])c[0-2]$')::integer-substring(p_b from '^r([0-6])c[0-2]$')::integer)=1
        and abs(substring(p_a from '^r[0-6]c([0-2])$')::integer-substring(p_b from '^r[0-6]c([0-2])$')::integer)<=1)
    )
  end
$$;

create or replace function public.bf_trophy_wars_can_move(p_state jsonb,p_piece jsonb,p_target text)
returns boolean language plpgsql immutable set search_path=public,pg_temp as $$
declare
  start_node text:=p_piece->>'node_id';
  max_steps integer:=coalesce((public.bf_trophy_wars_class_rules(p_piece->>'class')->>'movement')::integer,1)
    +least(1,greatest(0,coalesce((p_piece->>'movement_bonus')::integer,0)));
  can_leap boolean:=(p_piece->>'class'='leaper');
begin
  if start_node is null or p_target !~ '^r[0-6]c[0-2]$' or p_target=start_node
    or exists(select 1 from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) x
      where x->>'node_id'=p_target and coalesce((x->>'hp')::integer,0)>0) then
    return false;
  end if;
  return exists(
    with recursive paths(node_id,steps,leapt,path) as (
      select start_node,0,false,array[start_node]::text[]
      union all
      select n.node_id,p.steps+1,
        p.leapt or (n.occupied_side is not null),
        p.path||n.node_id
      from paths p
      cross join lateral (
        select 'r'||r::text||'c'||c::text as node_id,
          (select x->>'side'
            from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) x
            where x->>'node_id'='r'||r::text||'c'||c::text
              and coalesce((x->>'hp')::integer,0)>0
            limit 1) as occupied_side
        from generate_series(0,6) r cross join generate_series(0,2) c
      ) n
      where p.steps<max_steps
        and not (n.node_id=any(p.path))
        and public.bf_trophy_wars_adjacent(p.node_id,n.node_id)
        and (
          n.occupied_side is null
          or (can_leap and not p.leapt and n.occupied_side<>p_piece->>'side')
        )
    )
    select 1 from paths where node_id=p_target and steps between 1 and max_steps
  );
end
$$;

create or replace function public.bf_trophy_wars_roll(p_piece jsonb)
returns text language plpgsql volatile set search_path=public,pg_temp as $$
declare
  spinner jsonb:=public.bf_trophy_wars_class_rules(p_piece->>'class')->'spinner';
  form_bonus integer:=case when p_piece->>'form' in ('invaluable','monochrome','gold') then 10 else 0 end;
  hit_chance numeric;
  miss_chance numeric;
  protect_chance numeric;
  counter_chance numeric;
  roll_value numeric;
begin
  hit_chance:=(spinner->>'hit')::numeric+greatest(form_bonus,coalesce((p_piece->>'hit_bonus')::integer,0));
  counter_chance:=(spinner->>'counter')::numeric+greatest(0,coalesce((p_piece->>'counter_bonus')::integer,0));
  miss_chance:=greatest(0,(spinner->>'miss')::numeric
    -greatest(form_bonus,coalesce((p_piece->>'hit_bonus')::integer,0))
    -greatest(0,coalesce((p_piece->>'counter_bonus')::integer,0)));
  protect_chance:=(spinner->>'protect')::numeric;
  roll_value:=random()*(hit_chance+miss_chance+protect_chance+counter_chance);
  if roll_value<hit_chance then return 'hit'; end if;
  roll_value:=roll_value-hit_chance;
  if roll_value<miss_chance then return 'miss'; end if;
  roll_value:=roll_value-miss_chance;
  if roll_value<protect_chance then return 'protect'; end if;
  return 'counter';
end
$$;

create or replace function public.bf_trophy_wars_board_art()
returns jsonb language sql immutable set search_path=public,pg_temp as $$
  with nodes as (
    select 'r'||r::text||'c'||c::text as id,r as board_row,c as board_column,
      case c when 0 then 21.3 when 1 then 50.0 else 78.5 end as x,
      (array[21.5,31.3,40.6,50.0,59.6,69.2,78.8])[(r+1)::integer] as y
    from generate_series(0,6) r cross join generate_series(0,2) c
  ), edges as (
    select jsonb_agg(jsonb_build_array(a.id,b.id) order by a.id,b.id) as value
    from nodes a cross join nodes b
    where a.id<b.id and public.bf_trophy_wars_adjacent(a.id,b.id)
  )
  select jsonb_build_object(
    'nodes',(select jsonb_agg(jsonb_build_object('id',id,'row',board_row,'column',board_column,'x',x,'y',y) order by board_row,board_column) from nodes),
    'edges',coalesce((select value from edges),'[]'::jsonb)
  )
$$;

create or replace function public.bf_trophy_wars_state()
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin
  if uid is null then raise exception 'Sign in to play Trophy Wars'; end if;
  select * into match_row from public.bf_trophy_wars_matches
    where user_id=uid order by created_at desc limit 1;
  return jsonb_build_object(
    'gems',coalesce((select balance from public.bf_trophy_wars_gems where user_id=uid),0),
    'owned_trophies',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'image_path',c.image_path,'active',c.active,
      'created_at',c.created_at,'quantity',p.quantity,
      'invaluable_quantity',p.invaluable_quantity,'monochrome_quantity',p.monochrome_quantity)
      order by c.name,c.id),'[]'::jsonb)
      from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
      where p.user_id=uid and p.quantity>0),
    'trophy_progress',(select coalesce(jsonb_agg(jsonb_build_object(
      'trophy_id',trophy_id,'wins',wins,'gold_unlocked_at',gold_unlocked_at) order by trophy_id),'[]'::jsonb)
      from public.bf_trophy_wars_trophy_progress where user_id=uid),
    'teams',(select coalesce(jsonb_agg(jsonb_build_object('slot',slot,'name',name,'roster',roster,'updated_at',updated_at)
      order by slot),'[]'::jsonb) from public.bf_trophy_wars_teams where user_id=uid),
    'match',case when match_row.id is null then null else jsonb_build_object(
      'id',match_row.id,'status',match_row.status,'state',match_row.state,
      'payout',match_row.payout,'forfeited',match_row.forfeited,
      'created_at',match_row.created_at,'completed_at',match_row.completed_at) end,
    'week_start',current_week,
    'leaderboard',(select coalesce(jsonb_agg(jsonb_build_object(
      'position',ranked.position,'user_id',ranked.user_id,'username',ranked.username,
      'wins',ranked.wins,'knockouts',ranked.knockouts,'base_hits',ranked.base_hits,'score',ranked.score)
      order by ranked.position),'[]'::jsonb)
      from (
        select row_number() over(order by s.score desc,s.wins desc,s.updated_at asc,p.username asc) as position,
          s.user_id,p.username,s.wins,s.knockouts,s.base_hits,s.score
        from public.bf_trophy_wars_weekly_scores s
        join public.profiles p on p.id=s.user_id
        where s.week_start=current_week
        order by s.score desc,s.wins desc,s.updated_at asc,p.username asc
        limit 100
      ) ranked)
  );
end
$$;

create or replace function public.bf_trophy_wars_team_save(p_slot smallint,p_name text,p_roster jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  item jsonb;
  rules jsonb;
  class_name text;
  saved public.bf_trophy_wars_teams;
begin
  if uid is null then raise exception 'Sign in to save a Trophy Wars team'; end if;
  if p_slot is null or p_slot not between 1 and 5 then raise exception 'Choose a valid team slot'; end if;
  if coalesce(length(trim(p_name)),0) not between 1 and 36 then raise exception 'Team names must be 1 to 36 characters'; end if;
  if coalesce(jsonb_typeof(p_roster),'')<>'array' then
    raise exception 'Choose exactly six trophies for your team';
  end if;
  if jsonb_array_length(p_roster)<>6 then
    raise exception 'Choose exactly six trophies for your team';
  end if;
  if not exists(select 1 from jsonb_array_elements(p_roster) x where x->>'class'='defender') then
    raise exception 'Every team needs a Defender';
  end if;
  for item in select value from jsonb_array_elements(p_roster) loop
    class_name:=item->>'class';
    rules:=public.bf_trophy_wars_class_rules(class_name);
    if rules is null or coalesce(item->>'form','') not in ('standard','invaluable','monochrome','gold')
      or coalesce(item->>'trophy_id','') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Choose a valid trophy and class for every team slot';
    end if;
    if (select count(*) from jsonb_array_elements(p_roster) x where x->>'class'=class_name)
      > (rules->>'max_per_team')::integer then
      raise exception 'Your team has too many of one class';
    end if;
  end loop;
  insert into public.bf_trophy_wars_teams(user_id,slot,name,roster)
    values(uid,p_slot,trim(p_name),p_roster)
    on conflict(user_id,slot) do update set name=excluded.name,roster=excluded.roster,updated_at=clock_timestamp()
    returning * into saved;
  return jsonb_build_object('slot',saved.slot,'name',saved.name,'roster',saved.roster,'updated_at',saved.updated_at);
end
$$;

create or replace function public.bf_trophy_wars_create(p_request_id uuid,p_roster jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  existing public.bf_trophy_wars_matches;
  match_id uuid:=gen_random_uuid();
  item jsonb;
  req record;
  inv record;
  class_name text;
  rules jsonb;
  trophy_row public.bf_trophy_catalog;
  next_side jsonb:='[]'::jsonb;
  pieces jsonb:='[]'::jsonb;
  powers jsonb:='[]'::jsonb;
  bot_classes jsonb:='[]'::jsonb;
  i integer;
  chosen_class text;
  selected_trophy uuid;
  image_path text;
  trophy_name text;
  form_name text;
  node_id text;
  state_value jsonb;
  art jsonb:=public.bf_trophy_wars_board_art();
begin
  if uid is null then raise exception 'Sign in to play Trophy Wars'; end if;
  if p_request_id is null then raise exception 'Restart the match and try again'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars:'||uid::text,0));
  select * into existing from public.bf_trophy_wars_matches where user_id=uid and request_id=p_request_id;
  if existing.id is not null then
    return jsonb_build_object('id',existing.id,'status',existing.status,'state',existing.state,'payout',existing.payout,'already_applied',true);
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches where user_id=uid and status='active') then
    raise exception 'Finish or forfeit your active Trophy Wars match first';
  end if;
  if coalesce(jsonb_typeof(p_roster),'')<>'array' then
    raise exception 'Choose exactly six trophies for your team';
  end if;
  if jsonb_array_length(p_roster)<>6 then
    raise exception 'Choose exactly six trophies for your team';
  end if;
  if not exists(select 1 from jsonb_array_elements(p_roster) x where x->>'class'='defender') then
    raise exception 'Every team needs a Defender';
  end if;
  for item in select value from jsonb_array_elements(p_roster) loop
    class_name:=item->>'class';
    rules:=public.bf_trophy_wars_class_rules(class_name);
    if rules is null then raise exception 'Choose a valid class for every trophy'; end if;
    if coalesce(item->>'form','') not in ('standard','invaluable','monochrome','gold')
      or coalesce(item->>'trophy_id','') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Choose a valid owned trophy for every team slot';
    end if;
    if (select count(*) from jsonb_array_elements(p_roster) x where x->>'class'=class_name)
      > (rules->>'max_per_team')::integer then
      raise exception 'Your team has too many of one class';
    end if;
  end loop;
  for req in
    select x->>'trophy_id' as trophy_id,
      count(*) filter(where x->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where x->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where x->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where x->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) x group by x->>'trophy_id'
  loop
    select p.quantity,p.invaluable_quantity,p.monochrome_quantity,
      c.name,c.image_path,c.id
    into inv
    from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
    where p.user_id=uid and p.trophy_id=req.trophy_id::uuid;
    if not found then raise exception 'Your team includes a trophy you do not own'; end if;
    if inv.quantity-inv.invaluable_quantity-inv.monochrome_quantity<req.standard_needed
      or inv.invaluable_quantity<req.invaluable_needed
      or inv.monochrome_quantity<req.monochrome_needed then
      raise exception 'Your team uses more copies than you own';
    end if;
    if req.gold_needed>0 and not exists(select 1 from public.bf_trophy_wars_trophy_progress
      where user_id=uid and trophy_id=req.trophy_id::uuid and gold_unlocked_at is not null) then
      raise exception 'Win with this trophy 20 times to unlock its Golden form';
    end if;
  end loop;

  for i in 1..6 loop
    item:=p_roster->(i-1);
    select c.name,c.image_path into trophy_name,image_path
      from public.bf_trophy_catalog c where c.id=(item->>'trophy_id')::uuid;
    form_name:=item->>'form';
    node_id:=case when i<=3 then 'r6c'||(i-1)::text else 'r5c'||(i-4)::text end;
    rules:=public.bf_trophy_wars_class_rules(item->>'class');
    pieces:=pieces||jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid()::text,'side','south','owner_user_id',uid,
      'trophy_id',item->>'trophy_id','trophy_name',trophy_name,'image_path',image_path,
      'form',form_name,'class',item->>'class','node_id',node_id,
      'hp',(rules->>'hits')::integer,'max_hp',(rules->>'hits')::integer,
      'damage_bonus',0,'movement_bonus',0,'hit_bonus',case when form_name in ('invaluable','monochrome','gold') then 10 else 0 end,
      'counter_bonus',0,'knockouts',0
    ));
  end loop;

  for i in 1..6 loop
    if i=1 then
      chosen_class:='defender';
    else
      select classes.class_name into chosen_class
      from unnest(array['leaper','all_rounder','exploder','ranger','offenser','defender']) as classes(class_name)
      where (select count(*) from jsonb_array_elements(bot_classes) b where b->>'class'=classes.class_name)
        < (public.bf_trophy_wars_class_rules(classes.class_name)->>'max_per_team')::integer
      order by random() limit 1;
    end if;
    bot_classes:=bot_classes||jsonb_build_array(jsonb_build_object('class',chosen_class));
    select c.id,c.name,c.image_path into selected_trophy,trophy_name,image_path
      from public.bf_trophy_catalog c
      where c.active and c.is_public
      order by random() limit 1;
    if selected_trophy is null then
      raise exception 'Trophy Wars needs at least one active public trophy in the catalog';
    end if;
    rules:=public.bf_trophy_wars_class_rules(chosen_class);
    node_id:=case when i<=3 then 'r0c'||(i-1)::text else 'r1c'||(i-4)::text end;
    pieces:=pieces||jsonb_build_array(jsonb_build_object(
      'id',gen_random_uuid()::text,'side','north','owner_user_id',null,
      'trophy_id',selected_trophy,'trophy_name',trophy_name,'image_path',image_path,
      'form','standard','class',chosen_class,'node_id',node_id,
      'hp',(rules->>'hits')::integer,'max_hp',(rules->>'hits')::integer,
      'damage_bonus',0,'movement_bonus',0,'hit_bonus',0,'counter_bonus',0,'knockouts',0
    ));
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('id',gen_random_uuid()::text,
      'node_id','r'||spot.spot_row::text||'c'||spot.spot_column::text,
      'type',(array['extra_hit','extra_movement','hit_chance','counter_chance','base_health','trophy_health'])[1+floor(random()*6)::integer],
      'collected_by',null) order by spot.spot_row,spot.spot_column),'[]'::jsonb)
  into powers
  from (
    select spot_row,spot_column from (
      select r as spot_row,c as spot_column from generate_series(2,4) r cross join generate_series(0,2) c
      order by random() limit 3
    ) choices
  ) spot;

  state_value:=art||jsonb_build_object(
    'map','ridgeback_pines','pieces',pieces,'powerups',powers,
    'base_hp',jsonb_build_object('north',3,'south',3),
    'active_side','south','turn_number',1,'moves_used',0,'attack_used',false,
    'turn_expires_at',clock_timestamp()+interval '10 seconds','winner',null,
    'stats',jsonb_build_object('north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',jsonb_build_object('knockouts',0,'base_hits',0)),
    'last_event',null
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state)
    values(match_id,uid,p_request_id,state_value);
  insert into public.bf_trophy_wars_gems(user_id,balance) values(uid,0) on conflict do nothing;
  return jsonb_build_object('id',match_id,'status','active','state',state_value,'payout',null,'already_applied',false);
end
$$;

create or replace function public.bf_trophy_wars_node_distance(p_from text,p_to text,p_limit integer default 3)
returns integer language plpgsql immutable set search_path=public,pg_temp as $$
declare distance integer;
begin
  if p_from is null or p_to is null then return null; end if;
  if p_from=p_to then return 0; end if;
  if public.bf_trophy_wars_adjacent(p_from,p_to) then return 1; end if;
  if p_limit<2 then return null; end if;
  select 2 into distance
  where exists(
    select 1 from generate_series(0,6) r cross join generate_series(0,2) c
    where public.bf_trophy_wars_adjacent(p_from,'r'||r::text||'c'||c::text)
      and public.bf_trophy_wars_adjacent('r'||r::text||'c'||c::text,p_to)
  );
  if distance=2 then return distance; end if;
  return null;
end
$$;

create or replace function public.bf_trophy_wars_apply_attack(
  p_state jsonb,p_attacker_id text,p_target_id text,p_base_side text default null
)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  attacker jsonb;
  target jsonb;
  attacker_outcome text;
  target_outcome text;
  distance integer;
  attacker_damage integer:=0;
  target_damage integer:=0;
  attacker_hp integer;
  target_hp integer;
  attacker_ko boolean:=false;
  target_ko boolean:=false;
  side text;
  other_side text;
  piece_list jsonb;
  stats_value jsonb:=coalesce(p_state->'stats','{}'::jsonb);
  base_hp_value jsonb:=coalesce(p_state->'base_hp','{}'::jsonb);
  last_event jsonb;
  winner text;
begin
  select value into attacker from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
    where value->>'id'=p_attacker_id and coalesce((value->>'hp')::integer,0)>0;
  if attacker is null then raise exception 'Choose a trophy that is still in the battle'; end if;
  side:=attacker->>'side';
  other_side:=case when side='north' then 'south' else 'north' end;
  attacker_outcome:=public.bf_trophy_wars_roll(attacker);

  if p_base_side is not null then
    if p_base_side<>other_side then raise exception 'Choose the opposing base'; end if;
    if attacker->>'class'='exploder' then raise exception 'Exploders cannot attack a base'; end if;
    if (side='south' and (attacker->>'node_id') !~ '^r[0-1]c[0-2]$')
      or (side='north' and (attacker->>'node_id') !~ '^r[5-6]c[0-2]$') then
      raise exception 'Move next to the enemy base before attacking it';
    end if;
    if attacker_outcome='hit' then
      base_hp_value:=jsonb_set(base_hp_value,array[p_base_side],
        to_jsonb(greatest(0,(base_hp_value->>p_base_side)::integer-1)),true);
      if side='south' then
        stats_value:=jsonb_set(stats_value,'{south,base_hits}',
          to_jsonb(coalesce((stats_value->'south'->>'base_hits')::integer,0)+1),true);
      end if;
    end if;
    last_event:=jsonb_build_object('kind','base_attack','attacker_id',p_attacker_id,
      'base_side',p_base_side,'attacker_outcome',attacker_outcome,'target_outcome',null,
      'damage',case when attacker_outcome='hit' then 1 else 0 end);
  else
    select value into target from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
      where value->>'id'=p_target_id and coalesce((value->>'hp')::integer,0)>0;
    if target is null or target->>'side'=side then raise exception 'Choose an opposing trophy still in the battle'; end if;
    distance:=public.bf_trophy_wars_node_distance(attacker->>'node_id',target->>'node_id',2);
    if distance is null or distance>(case when attacker->>'class'='ranger' then 2 else 1 end) then
      raise exception 'That trophy is out of attack range';
    end if;
    if distance=1 and (attacker->>'class'='exploder' or target->>'class'='exploder') then
      attacker_damage:=1;
      target_damage:=1;
      attacker_outcome:='explosion';
      target_outcome:='explosion';
    else
      if distance=1 then target_outcome:=public.bf_trophy_wars_roll(target); end if;
      if target_outcome='hit' and attacker_outcome not in ('protect','counter') then
        attacker_damage:=greatest(attacker_damage,1+coalesce((target->>'damage_bonus')::integer,0));
      end if;
      if target_outcome='counter' and attacker_outcome='hit' then
        attacker_damage:=greatest(attacker_damage,1+coalesce((attacker->>'damage_bonus')::integer,0));
      end if;
      if attacker_outcome='hit' and target_outcome not in ('protect','counter') then
        target_damage:=greatest(target_damage,1+coalesce((attacker->>'damage_bonus')::integer,0));
      end if;
      if attacker_outcome='counter' and target_outcome='hit' then
        target_damage:=greatest(target_damage,1+coalesce((target->>'damage_bonus')::integer,0));
      end if;
    end if;

    attacker_hp:=greatest(0,(attacker->>'hp')::integer-attacker_damage);
    target_hp:=greatest(0,(target->>'hp')::integer-target_damage);
    attacker_ko:=attacker_hp=0 and attacker_damage>0;
    target_ko:=target_hp=0 and target_damage>0;
    select coalesce(jsonb_agg(
      case
        when value->>'id'=p_attacker_id then
          value||jsonb_build_object('hp',attacker_hp,'node_id',case when attacker_ko then null else value->'node_id' end,
            'knockouts',coalesce((value->>'knockouts')::integer,0)+case when target_ko then 1 else 0 end,
            'hit_bonus',case when target_ko then least(20,coalesce((value->>'hit_bonus')::integer,0)+10) else coalesce((value->>'hit_bonus')::integer,0) end)
        when value->>'id'=p_target_id then
          value||jsonb_build_object('hp',target_hp,'node_id',case when target_ko then null else value->'node_id' end,
            'knockouts',coalesce((value->>'knockouts')::integer,0)+case when attacker_ko then 1 else 0 end,
            'hit_bonus',case when attacker_ko then least(20,coalesce((value->>'hit_bonus')::integer,0)+10) else coalesce((value->>'hit_bonus')::integer,0) end)
        else value
      end order by ordinal
    ),'[]'::jsonb) into piece_list
    from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);

    if side='south' and target_ko then
      stats_value:=jsonb_set(stats_value,'{south,knockouts}',
        to_jsonb(coalesce((stats_value->'south'->>'knockouts')::integer,0)+1),true);
    elsif side='north' and attacker_ko then
      stats_value:=jsonb_set(stats_value,'{south,knockouts}',
        to_jsonb(coalesce((stats_value->'south'->>'knockouts')::integer,0)+1),true);
    end if;
    last_event:=jsonb_build_object('kind','trophy_attack','attacker_id',p_attacker_id,
      'target_id',p_target_id,'distance',distance,'attacker_outcome',attacker_outcome,
      'target_outcome',target_outcome,'attacker_damage',attacker_damage,'target_damage',target_damage,
      'attacker_knocked_out',attacker_ko,'target_knocked_out',target_ko);
  end if;

  if coalesce((base_hp_value->>'north')::integer,3)<=0 then winner:='south';
  elsif coalesce((base_hp_value->>'south')::integer,3)<=0 then winner:='north';
  elsif not exists(select 1 from jsonb_array_elements(coalesce(case when p_base_side is null then piece_list else p_state->'pieces' end,'[]'::jsonb)) x
    where x->>'side'='north' and coalesce((x->>'hp')::integer,0)>0) then winner:='south';
  elsif not exists(select 1 from jsonb_array_elements(coalesce(case when p_base_side is null then piece_list else p_state->'pieces' end,'[]'::jsonb)) x
    where x->>'side'='south' and coalesce((x->>'hp')::integer,0)>0) then winner:='north';
  end if;

  return p_state||jsonb_build_object(
    'pieces',case when p_base_side is null then piece_list else p_state->'pieces' end,
    'base_hp',base_hp_value,'stats',stats_value,'last_event',last_event,'winner',winner
  );
end
$$;

create or replace function public.bf_trophy_wars_apply_team_attack(
  p_state jsonb,p_attacker_ids text[],p_target_id text
)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  piece_id text;
  piece jsonb;
  attacker_side text;
  attacker_count integer:=coalesce(cardinality(p_attacker_ids),0);
begin
  if attacker_count<1 or attacker_count>2 then raise exception 'Choose one or two trophies to attack'; end if;
  if attacker_count<>(select count(distinct chosen_id) from unnest(p_attacker_ids) as choices(chosen_id)) then
    raise exception 'Choose two different attackers';
  end if;
  select value into piece from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
    where value->>'id'=p_target_id and coalesce((value->>'hp')::integer,0)>0;
  if piece is null then raise exception 'Choose an opposing trophy still in the battle'; end if;
  attacker_side:=case when piece->>'side'='north' then 'south' else 'north' end;
  foreach piece_id in array p_attacker_ids loop
    select value into piece from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
      where value->>'id'=piece_id and coalesce((value->>'hp')::integer,0)>0;
    if piece is null or piece->>'side'<>attacker_side then
      raise exception 'Choose active trophies from the same team';
    end if;
    if exists(select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
        where x->>'id'=p_target_id and coalesce((x->>'hp')::integer,0)>0) then
      state_value:=public.bf_trophy_wars_apply_attack(state_value,piece_id,p_target_id,null);
    else
      exit;
    end if;
    if state_value->>'winner' is not null then exit; end if;
  end loop;
  return state_value;
end
$$;

create or replace function public.bf_trophy_wars_collect_powerup(
  p_state jsonb,p_piece_id text,p_node_id text
)
returns jsonb language plpgsql immutable set search_path=public,pg_temp as $$
declare
  picked jsonb;
  piece jsonb;
  power_id text;
  power_type text;
  side text;
  pieces_next jsonb;
  powers_next jsonb;
  base_hp_next jsonb:=coalesce(p_state->'base_hp','{}'::jsonb);
  piece_next jsonb;
begin
  select value into piece from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
    where value->>'id'=p_piece_id;
  if piece is null or piece->>'powerup_id' is not null then return p_state; end if;
  select value into picked from jsonb_array_elements(coalesce(p_state->'powerups','[]'::jsonb)) value
    where value->>'node_id'=p_node_id and value->>'collected_by' is null limit 1;
  if picked is null then return p_state; end if;
  power_id:=picked->>'id';
  power_type:=picked->>'type';
  side:=piece->>'side';
  piece_next:=piece||jsonb_build_object('powerup_id',power_id);
  if power_type='extra_hit' then
    piece_next:=piece_next||jsonb_build_object('damage_bonus',coalesce((piece->>'damage_bonus')::integer,0)+1);
  elsif power_type='extra_movement' then
    piece_next:=piece_next||jsonb_build_object('movement_bonus',coalesce((piece->>'movement_bonus')::integer,0)+1);
  elsif power_type='hit_chance' then
    if coalesce((piece->>'hit_bonus')::integer,0)<20 then
      piece_next:=piece_next||jsonb_build_object('hit_bonus',least(20,coalesce((piece->>'hit_bonus')::integer,0)+10));
    end if;
  elsif power_type='counter_chance' then
    piece_next:=piece_next||jsonb_build_object('counter_bonus',coalesce((piece->>'counter_bonus')::integer,0)+10);
  elsif power_type='base_health' then
    base_hp_next:=jsonb_set(base_hp_next,array[side],to_jsonb(coalesce((base_hp_next->>side)::integer,3)+1),true);
  elsif power_type='trophy_health' then
    piece_next:=piece_next||jsonb_build_object('hp',(piece->>'hp')::integer+1,'max_hp',(piece->>'max_hp')::integer+1);
  end if;
  select coalesce(jsonb_agg(case when value->>'id'=p_piece_id then piece_next else value end order by ordinal),'[]'::jsonb)
    into pieces_next
    from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
  select coalesce(jsonb_agg(case when value->>'id'=power_id then value||jsonb_build_object('collected_by',p_piece_id) else value end
      order by ordinal),'[]'::jsonb)
    into powers_next
    from jsonb_array_elements(coalesce(p_state->'powerups','[]'::jsonb)) with ordinality as items(value,ordinal);
  return p_state||jsonb_build_object('pieces',pieces_next,'powerups',powers_next,'base_hp',base_hp_next,
    'last_event',jsonb_build_object('kind','powerup','piece_id',p_piece_id,'powerup_type',power_type));
end
$$;

create or replace function public.bf_trophy_wars_bot_turn(p_state jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  attacker_id text;
  target_id text;
  piece_id text;
  target_node text;
  source_node text;
  target_base text;
  move_count integer:=0;
  attack_done boolean:=false;
  round_step integer;
  piece jsonb;
  pieces_next jsonb;
  winner text;
begin
  if state_value->>'winner' is not null then return state_value; end if;
  if (select count(*) from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
      where x->>'side'='north' and coalesce((x->>'hp')::integer,0)>0)<=2
    and (select count(*) from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
      where x->>'side'='south' and coalesce((x->>'hp')::integer,0)>0)>=6 then
    state_value:=state_value||jsonb_build_object('winner','south',
      'last_event',jsonb_build_object('kind','bot_forfeit','message','The opposing team forfeited.'));
    return state_value;
  end if;

  for round_step in 1..4 loop
    if not attack_done then
      select a.value->>'id',t.value->>'id',null::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        join jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) t(value)
          on t.value->>'side'='south' and coalesce((t.value->>'hp')::integer,0)>0
        where a.value->>'side'='north' and coalesce((a.value->>'hp')::integer,0)>0
          and public.bf_trophy_wars_node_distance(a.value->>'node_id',t.value->>'node_id',2)
            <=case when a.value->>'class'='ranger' then 2 else 1 end
        order by coalesce((t.value->>'hp')::integer,1),random()
        limit 1;
      if attacker_id is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,null);
        attack_done:=true;
        if state_value->>'winner' is not null then exit; end if;
        continue;
      end if;
      select a.value->>'id',null::text,'south'::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        where a.value->>'side'='north' and a.value->>'class'<>'exploder'
          and coalesce((a.value->>'hp')::integer,0)>0
          and (a.value->>'node_id') ~ '^r6c[0-2]$'
        order by random() limit 1;
      if attacker_id is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,null,target_base);
        attack_done:=true;
        if state_value->>'winner' is not null then exit; end if;
        continue;
      end if;
    end if;
    if move_count<2 then
      select p.value->>'id',p.value->>'node_id',n.node_id
        into piece_id,source_node,target_node
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) p(value)
        cross join lateral (
          select 'r'||r::text||'c'||c::text as node_id,r as row,c as column
          from generate_series(0,6) r cross join generate_series(0,2) c
          where public.bf_trophy_wars_can_move(state_value,p.value,'r'||r::text||'c'||c::text)
        ) n
        where p.value->>'side'='north' and coalesce((p.value->>'hp')::integer,0)>0
          and not exists(select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
            where x->>'node_id'=n.node_id and coalesce((x->>'hp')::integer,0)>0)
        order by case when n.row>substring(p.value->>'node_id' from '^r([0-6])c[0-2]$')::integer then 0 else 1 end,
          n.row desc,abs(n.column-substring(p.value->>'node_id' from '^r[0-6]c([0-2])$')::integer),random()
        limit 1;
      if piece_id is not null then
        select coalesce(jsonb_agg(case when value->>'id'=piece_id
          then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
          into pieces_next
          from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
        state_value:=state_value||jsonb_build_object('pieces',pieces_next);
        move_count:=move_count+1;
        state_value:=state_value||jsonb_build_object('last_event',jsonb_build_object(
          'kind','bot_move','piece_id',piece_id,'from',source_node,'to',target_node));
        state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
        piece_id:=null;
      else
        move_count:=2;
      end if;
    end if;
  end loop;
  if state_value->>'winner' is null then
    state_value:=state_value||jsonb_build_object('active_side','south',
      'turn_number',coalesce((state_value->>'turn_number')::integer,1)+1,
      'moves_used',0,'attack_used',false,'turn_expires_at',clock_timestamp()+interval '10 seconds');
  end if;
  return state_value;
end
$$;

create or replace function public.bf_trophy_wars_finish(
  p_match_id uuid,p_state jsonb,p_winner text,p_forfeited boolean default false
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  match_row public.bf_trophy_wars_matches;
  uid uuid;
  player_stats jsonb:=coalesce(p_state->'stats'->'south','{}'::jsonb);
  knockouts integer:=greatest(0,coalesce((player_stats->>'knockouts')::integer,0));
  base_hits integer:=greatest(0,coalesce((player_stats->>'base_hits')::integer,0));
  won boolean:=p_winner='south';
  coins_amount integer;
  xp_amount integer;
  gem_amount integer;
  xp_base integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
  gem_index integer;
  trophy_piece jsonb;
  trophy_wins integer;
  payout_value jsonb;
begin
  if p_winner not in ('north','south') then raise exception 'A completed match needs a winner'; end if;
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null then raise exception 'Trophy Wars match not found'; end if;
  if match_row.payout is not null then return match_row.payout; end if;
  uid:=match_row.user_id;
  coins_amount:=(case when won then 1000 else 300 end)+knockouts*100+base_hits*200;
  xp_base:=case when won then 600 else 200 end;
  xp_amount:=xp_base+knockouts*100+base_hits*200;
  if p_forfeited and (knockouts<2 or base_hits<1) then xp_amount:=0; end if;
  perform public.bf_credit_coins(uid,'trophy-wars:'||p_match_id::text,'minigame',coins_amount,
    jsonb_build_object('game','trophy_wars','match_id',p_match_id,'outcome',p_winner,
      'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));
  if xp_amount>0 then
    update public.profiles
      set total_xp=total_xp+xp_amount,level=public.level_for_xp(total_xp+xp_amount)
      where id=uid;
  end if;
  gem_amount:=case when won then 20 else 5 end;
  for gem_index in 1..(knockouts+base_hits) loop
    gem_amount:=gem_amount+case when won then 5+floor(random()*6)::integer else 1+floor(random()*4)::integer end;
  end loop;
  insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)
    values(uid,'match:'||p_match_id::text,gem_amount,
      jsonb_build_object('match_id',p_match_id,'outcome',p_winner,'knockouts',knockouts,'base_hits',base_hits))
    on conflict(user_id,event_key) do nothing;
  if found then
    insert into public.bf_trophy_wars_gems(user_id,balance,updated_at)
      values(uid,gem_amount,clock_timestamp())
      on conflict(user_id) do update set balance=bf_trophy_wars_gems.balance+excluded.balance,
        updated_at=clock_timestamp();
  else
    select amount into gem_amount from public.bf_trophy_wars_gem_events
      where user_id=uid and event_key='match:'||p_match_id::text;
  end if;
  if won then
    for trophy_piece in select value from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
      where value->>'side'='south' loop
      insert into public.bf_trophy_wars_trophy_progress(user_id,trophy_id,wins)
        values(uid,(trophy_piece->>'trophy_id')::uuid,1)
        on conflict(user_id,trophy_id) do update set wins=bf_trophy_wars_trophy_progress.wins+1,
          updated_at=clock_timestamp()
        returning wins into trophy_wins;
      if trophy_wins>=20 then
        update public.bf_trophy_wars_trophy_progress
          set gold_unlocked_at=coalesce(gold_unlocked_at,clock_timestamp()),updated_at=clock_timestamp()
          where user_id=uid and trophy_id=(trophy_piece->>'trophy_id')::uuid;
      end if;
    end loop;
  end if;
  insert into public.bf_trophy_wars_weekly_scores(week_start,user_id,wins,knockouts,base_hits,score,updated_at)
    values(week_value,uid,case when won then 1 else 0 end,knockouts,base_hits,
      (case when won then 1000 else 0 end)+knockouts*100+base_hits*200,clock_timestamp())
    on conflict(week_start,user_id) do update set
      wins=bf_trophy_wars_weekly_scores.wins+excluded.wins,
      knockouts=bf_trophy_wars_weekly_scores.knockouts+excluded.knockouts,
      base_hits=bf_trophy_wars_weekly_scores.base_hits+excluded.base_hits,
      score=bf_trophy_wars_weekly_scores.score+excluded.score,
      updated_at=clock_timestamp();
  payout_value:=jsonb_build_object('winner',p_winner,'coins',coins_amount,'xp',xp_amount,
    'gems',gem_amount,'knockouts',knockouts,'base_hits',base_hits,'forfeited',p_forfeited);
  update public.bf_trophy_wars_matches
    set state=p_state||jsonb_build_object('winner',p_winner,'payout',payout_value),
      payout=payout_value,forfeited=p_forfeited,status='completed',completed_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=p_match_id;
  return payout_value;
end
$$;

create or replace function public.bf_trophy_wars_action(
  p_match_id uuid,p_request_id uuid,p_action text,p_payload jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  receipt public.bf_trophy_wars_action_receipts;
  state_value jsonb;
  payout_value jsonb;
  piece jsonb;
  piece_id text:=p_payload->>'piece_id';
  target_node text:=p_payload->>'node_id';
  target_id text:=p_payload->>'target_id';
  target_base text:=p_payload->>'target_base';
  attacker_ids text[];
  pieces_next jsonb;
  used_moves integer;
  response jsonb;
  forfeiting boolean:=false;
begin
  if uid is null then raise exception 'Sign in to play Trophy Wars'; end if;
  if p_request_id is null then raise exception 'Restart that action and try again'; end if;
  select * into receipt from public.bf_trophy_wars_action_receipts
    where user_id=uid and request_id=p_request_id;
  if receipt.request_id is not null then return receipt.result; end if;
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null or match_row.user_id<>uid then raise exception 'Trophy Wars match not found'; end if;
  if match_row.status='completed' then
    return jsonb_build_object('id',match_row.id,'status',match_row.status,'state',match_row.state,
      'payout',match_row.payout,'already_applied',true);
  end if;
  state_value:=match_row.state;
  if p_action not in ('move','attack','end_turn','forfeit','tick') then
    raise exception 'Choose a valid Trophy Wars action';
  end if;

  if p_action='tick' then
    if state_value->>'active_side'<>'south'
      or coalesce((state_value->>'turn_expires_at')::timestamptz,clock_timestamp())>clock_timestamp() then
      return jsonb_build_object('id',match_row.id,'status',match_row.status,'state',state_value,
        'payout',match_row.payout,'already_applied',false);
    end if;
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false);
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
  elsif p_action='forfeit' then
    state_value:=state_value||jsonb_build_object('winner','north',
      'last_event',jsonb_build_object('kind','player_forfeit','message','You forfeited this match.'));
    forfeiting:=true;
  else
    if state_value->>'active_side'<>'south' then raise exception 'Wait for your turn'; end if;
    if coalesce((state_value->>'turn_expires_at')::timestamptz,clock_timestamp())<=clock_timestamp() then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
        'last_event',jsonb_build_object('kind','turn_expired','message','Your turn expired.'));
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    elsif p_action='move' then
      if coalesce((state_value->>'moves_used')::integer,0)>=2 then raise exception 'You have used both moves this turn'; end if;
      select value into piece from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
        where value->>'id'=piece_id and value->>'side'='south' and coalesce((value->>'hp')::integer,0)>0;
      if piece is null then raise exception 'Choose one of your trophies still in the battle'; end if;
      if not public.bf_trophy_wars_can_move(state_value,piece,target_node) then
        raise exception 'That landing spot is not a legal move';
      end if;
      select coalesce(jsonb_agg(case when value->>'id'=piece_id
        then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
        into pieces_next
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
      used_moves:=coalesce((state_value->>'moves_used')::integer,0)+1;
      state_value:=state_value||jsonb_build_object('pieces',pieces_next,'moves_used',used_moves,
        'turn_expires_at',clock_timestamp()+interval '10 seconds',
        'last_event',jsonb_build_object('kind','move','piece_id',piece_id,'from',piece->>'node_id','to',target_node));
      state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
    elsif p_action='attack' then
      if coalesce((state_value->>'attack_used')::boolean,false) then raise exception 'You have already attacked this turn'; end if;
      select value into piece from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
        where value->>'id'=piece_id and value->>'side'='south' and coalesce((value->>'hp')::integer,0)>0;
      if piece is null then raise exception 'Choose one of your trophies still in the battle'; end if;
      if target_base is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,piece_id,null,target_base);
      else
        if target_id is null then raise exception 'Choose an opposing trophy or base'; end if;
        if jsonb_typeof(p_payload->'attacker_ids')='array' then
          select array_agg(value order by ordinal) into attacker_ids
            from jsonb_array_elements_text(p_payload->'attacker_ids') with ordinality as attackers(value,ordinal);
        else
          attacker_ids:=array[piece_id];
        end if;
        state_value:=public.bf_trophy_wars_apply_team_attack(state_value,attacker_ids,target_id);
      end if;
      state_value:=state_value||jsonb_build_object('attack_used',true,
        'turn_expires_at',clock_timestamp()+interval '10 seconds');
    elsif p_action='end_turn' then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false);
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    end if;

    if p_action in ('move','attack') and state_value->>'winner' is null
      and coalesce((state_value->>'moves_used')::integer,0)>=2
      and coalesce((state_value->>'attack_used')::boolean,false) then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false);
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    end if;
  end if;

  if state_value->>'winner' in ('north','south') then
    payout_value:=public.bf_trophy_wars_finish(p_match_id,state_value,state_value->>'winner',forfeiting);
    select state into state_value from public.bf_trophy_wars_matches where id=p_match_id;
  else
    update public.bf_trophy_wars_matches set state=state_value,updated_at=clock_timestamp() where id=p_match_id;
  end if;
  response:=jsonb_build_object('id',p_match_id,
    'status',case when state_value->>'winner' is null then 'active' else 'completed' end,
    'state',state_value,'payout',coalesce(payout_value,match_row.payout),'already_applied',false);
  insert into public.bf_trophy_wars_action_receipts(user_id,request_id,match_id,result)
    values(uid,p_request_id,p_match_id,response);
  return response;
end
$$;

revoke all on function public.bf_trophy_wars_class_rules(text),
  public.bf_trophy_wars_adjacent(text,text),
  public.bf_trophy_wars_can_move(jsonb,jsonb,text),
  public.bf_trophy_wars_roll(jsonb),
  public.bf_trophy_wars_board_art(),
  public.bf_trophy_wars_node_distance(text,text,integer),
  public.bf_trophy_wars_apply_attack(jsonb,text,text,text),
  public.bf_trophy_wars_apply_team_attack(jsonb,text[],text),
  public.bf_trophy_wars_collect_powerup(jsonb,text,text),
  public.bf_trophy_wars_bot_turn(jsonb),
  public.bf_trophy_wars_finish(uuid,jsonb,text,boolean)
  from public,anon,authenticated;
revoke all on function public.bf_trophy_wars_state(),
  public.bf_trophy_wars_create(uuid,jsonb),
  public.bf_trophy_wars_action(uuid,uuid,text,jsonb),
  public.bf_trophy_wars_team_save(smallint,text,jsonb)
  from public,anon;
grant execute on function public.bf_trophy_wars_state(),
  public.bf_trophy_wars_create(uuid,jsonb),
  public.bf_trophy_wars_action(uuid,uuid,text,jsonb),
  public.bf_trophy_wars_team_save(smallint,text,jsonb)
  to authenticated;

commit;
