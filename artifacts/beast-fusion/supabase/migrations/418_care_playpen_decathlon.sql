create table if not exists public.bf_care_decathlon_events (
  id uuid primary key default gen_random_uuid(),
  sport text not null check (sport in (
    'Rock Climbing','100m Sprint','Hurdles','Archery','Swimming','Throwing',
    'Gymnastics','Javelin','Cycling','Long Jump','Pole Vault'
  )),
  primary_stat text not null check (primary_stat in ('strength','beauty','speed','endurance')),
  status text not null default 'running' check (status in ('running','finished')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  finished_at timestamptz,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  check (ends_at > starts_at)
);

create index if not exists bf_care_decathlon_events_open_sport_idx
  on public.bf_care_decathlon_events(sport, starts_at)
  where status = 'running';

create table if not exists public.bf_care_decathlon_racers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.bf_care_decathlon_events(id) on delete cascade,
  lane_number smallint not null check (lane_number between 1 and 10),
  user_id uuid references auth.users(id) on delete cascade,
  card_id uuid,
  source_card_id uuid,
  is_bot boolean not null default false,
  runner_name text not null,
  card_snapshot jsonb not null,
  primary_stat_points bigint not null default 0 check (primary_stat_points >= 0),
  luck_points bigint not null default 0 check (luck_points >= 0),
  performance_score numeric(18,10) not null check (performance_score > 0),
  place smallint check (place between 1 and 10),
  medals_awarded integer not null default 0 check (medals_awarded >= 0),
  created_at timestamptz not null default clock_timestamp(),
  unique (event_id, lane_number),
  check (is_bot or (user_id is not null and card_id is not null))
);

create index if not exists bf_care_decathlon_racers_event_lane_idx
  on public.bf_care_decathlon_racers(event_id, lane_number);
create index if not exists bf_care_decathlon_racers_user_card_idx
  on public.bf_care_decathlon_racers(user_id, card_id, created_at desc)
  where user_id is not null;
create unique index if not exists bf_care_decathlon_one_active_race_per_pet_idx
  on public.bf_care_decathlon_racers(user_id, card_id)
  where user_id is not null and place is null;

create table if not exists public.bf_care_decathlon_medals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.bf_care_decathlon_medal_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.bf_care_decathlon_events(id) on delete cascade,
  racer_id uuid not null unique references public.bf_care_decathlon_racers(id) on delete cascade,
  placement smallint not null check (placement between 1 and 10),
  medals integer not null check (medals between 10 and 100 and medals % 10 = 0),
  created_at timestamptz not null default clock_timestamp()
);

alter table public.bf_care_decathlon_events enable row level security;
alter table public.bf_care_decathlon_racers enable row level security;
alter table public.bf_care_decathlon_medals enable row level security;
alter table public.bf_care_decathlon_medal_ledger enable row level security;
revoke all on public.bf_care_decathlon_events from public, anon, authenticated;
revoke all on public.bf_care_decathlon_racers from public, anon, authenticated;
revoke all on public.bf_care_decathlon_medals from public, anon, authenticated;
revoke all on public.bf_care_decathlon_medal_ledger from public, anon, authenticated;

create or replace function public.bf_care_decathlon_card_snapshot(p_card_id uuid)
returns jsonb
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'id',gen_random_uuid()::text,
    'owner_id','00000000-0000-0000-0000-000000000000',
    'name',case
      when c.category='Fusion' and nullif(trim(c.shared_name),'') is null then 'Public Fusion'
      else coalesce(nullif(trim(c.shared_name),''),c.name)
    end,
    'image_path',null,
    'element',c.element,
    'power',c.power,
    'category',c.category,
    'description',null,
    'recipe',null,
    'copies',1,
    'is_golden',false,
    'is_monochrome',false,
    'is_custom_card',false,
    'crop_x',50,
    'crop_y',50,
    'created_at',c.created_at,
    'secondary_element',c.secondary_element,
    'tertiary_element',c.tertiary_element,
    'rarity',c.rarity,
    'source_catalog_id',case when c.category='Animal' then c.source_catalog_id else null end,
    'species',case when c.category='Animal' then c.species else null end,
    'art_seed',case when c.category='Animal' then c.art_seed else null end,
    'shared_name',case
      when c.category='Fusion' and nullif(trim(c.shared_name),'') is null then 'Public Fusion'
      else coalesce(nullif(trim(c.shared_name),''),c.name)
    end,
    'shared_image_path',nullif(trim(c.shared_image_path),''),
    'nickname',null,
    'pet_nickname',null
  )
  from public.cards c
  where c.id=p_card_id
$function$;

revoke all on function public.bf_care_decathlon_card_snapshot(uuid) from public, anon, authenticated;

create or replace function public.bf_care_decathlon_finish_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  event_row public.bf_care_decathlon_events;
  payout record;
  inserted_rows integer;
begin
  select * into event_row
  from public.bf_care_decathlon_events
  where id=p_event_id
  for update;
  if not found or event_row.status<>'running' or event_row.ends_at>clock_timestamp() then
    return;
  end if;

  with ranked as (
    select r.id,row_number() over(order by r.performance_score desc,r.lane_number asc)::smallint as placement
    from public.bf_care_decathlon_racers r
    where r.event_id=p_event_id
  )
  update public.bf_care_decathlon_racers r
  set place=ranked.placement,
      medals_awarded=case when r.is_bot then 0 else greatest(10,(11-ranked.placement)*10) end
  from ranked
  where r.id=ranked.id;

  for payout in
    select r.user_id,r.id as racer_id,r.place,r.medals_awarded
    from public.bf_care_decathlon_racers r
    where r.event_id=p_event_id and not r.is_bot
    order by r.user_id,r.id
  loop
    insert into public.bf_care_decathlon_medals(user_id,balance)
    values(payout.user_id,0)
    on conflict(user_id) do nothing;

    insert into public.bf_care_decathlon_medal_ledger(user_id,event_id,racer_id,placement,medals)
    values(payout.user_id,p_event_id,payout.racer_id,payout.place,payout.medals_awarded)
    on conflict(racer_id) do nothing;
    get diagnostics inserted_rows = row_count;
    if inserted_rows>0 then
      update public.bf_care_decathlon_medals
      set balance=balance+payout.medals_awarded,updated_at=clock_timestamp()
      where user_id=payout.user_id;
    end if;
  end loop;

  update public.bf_care_decathlon_events
  set status='finished',finished_at=clock_timestamp()
  where id=p_event_id and status='running';
end
$function$;

revoke all on function public.bf_care_decathlon_finish_event(uuid) from public, anon, authenticated;

create or replace function public.bf_care_decathlon(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  requested_card uuid;
  pet_row public.cards;
  training_row public.bf_care_pet_training;
  event_row public.bf_care_decathlon_events;
  racer_row public.bf_care_decathlon_racers;
  bot_row record;
  due_event record;
  sport_values text[]:=array[
    'Rock Climbing','100m Sprint','Hurdles','Archery','Swimming','Throwing',
    'Gymnastics','Javelin','Cycling','Long Jump','Pole Vault'
  ];
  stat_values text[]:=array['strength','beauty','speed','endurance'];
  sport_value text;
  stat_value text;
  stat_points bigint:=0;
  luck_value bigint:=0;
  max_entries integer:=1;
  active_entries integer:=0;
  active_event_id uuid;
  lane_value smallint;
  bot_lane smallint;
  new_event boolean:=false;
  elapsed_ratio numeric:=0;
  min_score numeric:=0;
  max_score numeric:=1;
  total_score numeric:=1;
  event_json jsonb;
  bot_snapshot jsonb;
  racers_json jsonb;
  result_place smallint;
  result_medals integer:=0;
  medal_balance bigint:=0;
begin
  if uid is null then raise exception 'Sign in to use the Decathlon';end if;
  if p_action is null or p_action not in('state','join') then
    raise exception 'Unknown Decathlon action';
  end if;
  if coalesce(p_payload->>'card_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose an assigned Care Den pet';
  end if;
  requested_card:=(p_payload->>'card_id')::uuid;

  select c.* into pet_row
  from public.bf_care_pet_slots slot
  join public.cards c on c.id=slot.card_id and c.owner_id=slot.user_id
  where slot.user_id=uid and slot.card_id=requested_card
    and c.copies>0 and c.category in('Animal','Fusion');
  if not found then raise exception 'Choose an assigned Care Den pet';end if;

  insert into public.bf_care_decathlon_medals(user_id,balance)
  values(uid,0)
  on conflict(user_id) do nothing;

  if p_action='join' then
    perform 1 from public.profiles where id=uid for update;
    if not found then raise exception 'Player profile not found';end if;

    for due_event in
      select distinct e.id
      from public.bf_care_decathlon_events e
      join public.bf_care_decathlon_racers r on r.event_id=e.id
      where r.user_id=uid and e.status='running' and e.ends_at<=clock_timestamp()
      order by e.id
    loop
      perform public.bf_care_decathlon_finish_event(due_event.id);
    end loop;

    select e.id into active_event_id
    from public.bf_care_decathlon_racers r
    join public.bf_care_decathlon_events e on e.id=r.event_id
    where r.user_id=uid and r.card_id=requested_card
      and e.status='running' and e.ends_at>clock_timestamp()
    order by e.starts_at desc
    limit 1;
    if active_event_id is not null then
      return public.bf_care_decathlon('state',jsonb_build_object('card_id',requested_card));
    end if;

    select coalesce(a.pet_slot_count,1) into max_entries
    from public.bf_care_active a where a.user_id=uid;
    max_entries:=coalesce(max_entries,1);
    select count(*)::integer into active_entries
    from public.bf_care_decathlon_racers r
    join public.bf_care_decathlon_events e on e.id=r.event_id
    where r.user_id=uid and r.place is null
      and e.status='running' and e.ends_at>clock_timestamp();
    if active_entries>=max_entries then
      raise exception 'All unlocked pet slots are already competing';
    end if;

    select * into training_row
    from public.bf_care_pet_training
    where user_id=uid and card_id=requested_card;
    if found then
      luck_value:=greatest(0,training_row.luck_points);
    else
      luck_value:=0;
    end if;

    sport_value:=sport_values[1+floor(random()*array_length(sport_values,1))::integer];
    stat_value:=stat_values[1+floor(random()*array_length(stat_values,1))::integer];

    select e.* into event_row
    from public.bf_care_decathlon_events e
    where e.sport=sport_value and e.status='running' and e.ends_at>clock_timestamp()
      and exists(select 1 from public.bf_care_decathlon_racers r where r.event_id=e.id and r.is_bot)
    order by e.starts_at asc
    limit 1
    for update of e skip locked;

    if event_row.id is not null then
      select r.* into racer_row
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id and r.is_bot
      order by r.lane_number
      limit 1
      for update;
      if not found then
        event_row.id:=null;
      else
        stat_value:=event_row.primary_stat;
      end if;
    end if;

    if event_row.id is null then
      sport_value:=coalesce(sport_value,sport_values[1]);
      insert into public.bf_care_decathlon_events(sport,primary_stat,status,starts_at,ends_at,created_by)
      values(sport_value,stat_value,'running',clock_timestamp(),clock_timestamp()+interval '1 hour',uid)
      returning * into event_row;
      new_event:=true;
    end if;

    if new_event then
      for lane_value in 1..10 loop
        select slot.card_id,slot.user_id,c.category,c.shared_image_path,
          coalesce(t.strength_points,0) as strength_points,
          coalesce(t.beauty_points,0) as beauty_points,
          coalesce(t.speed_points,0) as speed_points,
          coalesce(t.endurance_points,0) as endurance_points,
          coalesce(t.luck_points,0) as luck_points
        into bot_row
        from public.bf_care_pet_slots slot
        join public.cards c on c.id=slot.card_id and c.owner_id=slot.user_id
        left join public.bf_care_pet_training t on t.user_id=slot.user_id and t.card_id=slot.card_id
        where c.copies>0 and c.category in('Animal','Fusion')
        order by case when slot.card_id=requested_card then 1 when slot.user_id=uid then 2 else 0 end,random()
        limit 1;
        if not found then raise exception 'There are no eligible pet racers yet';end if;

        stat_points:=case event_row.primary_stat
          when 'strength' then bot_row.strength_points
          when 'beauty' then bot_row.beauty_points
          when 'speed' then bot_row.speed_points
          when 'endurance' then bot_row.endurance_points
          else 0 end;
        bot_snapshot:=public.bf_care_decathlon_card_snapshot(bot_row.card_id);
        insert into public.bf_care_decathlon_racers(
          event_id,lane_number,user_id,card_id,source_card_id,is_bot,runner_name,
          card_snapshot,primary_stat_points,luck_points,performance_score
        )
        values(
          event_row.id,lane_value,null,null,bot_row.card_id,true,
          coalesce(bot_snapshot->>'name','Pet')||' · AI '||lane_value::text,
          bot_snapshot,
          stat_points,greatest(0,bot_row.luck_points),
          (0.99+random()*0.02)*(1+(stat_points+greatest(0,bot_row.luck_points))*0.0001)
        );
      end loop;
      select r.* into racer_row
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id and r.is_bot
      order by r.lane_number
      limit 1
      for update;
    end if;

    if not found then raise exception 'Could not reserve a Decathlon lane';end if;

    if training_row.user_id is null then
      stat_points:=0;
    else
      stat_points:=case event_row.primary_stat
        when 'strength' then training_row.strength_points
        when 'beauty' then training_row.beauty_points
        when 'speed' then training_row.speed_points
        when 'endurance' then training_row.endurance_points
        else 0 end;
    end if;
    update public.bf_care_decathlon_racers
    set user_id=uid,
        card_id=requested_card,
        source_card_id=null,
        is_bot=false,
        runner_name=coalesce(nullif(trim(pet_row.shared_name),''),case when pet_row.category='Fusion' then 'Public Fusion' else pet_row.name end),
        card_snapshot=public.bf_care_decathlon_card_snapshot(requested_card),
        primary_stat_points=greatest(0,stat_points),
        luck_points=greatest(0,luck_value),
        performance_score=(0.99+random()*0.02)*(1+(greatest(0,stat_points)+greatest(0,luck_value))*0.0001)
    where id=racer_row.id
    returning * into racer_row;

    return public.bf_care_decathlon('state',jsonb_build_object('card_id',requested_card));
  end if;

  for due_event in
    select distinct e.id
    from public.bf_care_decathlon_events e
    join public.bf_care_decathlon_racers r on r.event_id=e.id
    where r.user_id=uid and r.card_id=requested_card
      and e.status='running' and e.ends_at<=clock_timestamp()
    order by e.id
  loop
    perform public.bf_care_decathlon_finish_event(due_event.id);
  end loop;

  select e.* into event_row
  from public.bf_care_decathlon_racers r
  join public.bf_care_decathlon_events e on e.id=r.event_id
  where r.user_id=uid and r.card_id=requested_card
  order by e.starts_at desc
  limit 1;

  if event_row.id is not null then
    if event_row.status='running' then
      elapsed_ratio:=least(1,greatest(0,extract(epoch from clock_timestamp()-event_row.starts_at)/3600));
    else
      elapsed_ratio:=1;
    end if;

    select coalesce(min(performance_score),0),coalesce(max(performance_score),1),
      greatest(coalesce(sum(performance_score),1),0.00000001)
    into min_score,max_score,total_score
    from public.bf_care_decathlon_racers
    where event_id=event_row.id;
    max_score:=greatest(max_score,min_score+0.00000001);

    with scored as (
      select r.*,
        case when event_row.status='finished' then greatest(0,100-(r.place-1))
          else elapsed_ratio*(92+8*((r.performance_score-min_score)/(max_score-min_score))) end as progress_value,
        (r.performance_score/total_score)*100 as odds_value
      from public.bf_care_decathlon_racers r
      where r.event_id=event_row.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',scored.id,
      'name',scored.runner_name,
      'is_bot',scored.is_bot,
      'is_mine',coalesce(scored.user_id=uid,false),
      'card',scored.card_snapshot,
      'primary_stat_points',scored.primary_stat_points,
      'luck_points',scored.luck_points,
      'progress_pct',round(greatest(0,least(100,scored.progress_value))::numeric,1),
      'odds_pct',round(scored.odds_value::numeric,1),
      'place',scored.place,
      'medals_awarded',scored.medals_awarded
    ) order by scored.progress_value desc,scored.performance_score desc,scored.lane_number),'[]'::jsonb)
    into racers_json
    from scored;

    select r.place,r.medals_awarded into result_place,result_medals
    from public.bf_care_decathlon_racers r
    where r.event_id=event_row.id and r.user_id=uid and r.card_id=requested_card;

    event_json:=jsonb_build_object(
      'id',event_row.id,
      'sport',event_row.sport,
      'primary_stat',event_row.primary_stat,
      'status',event_row.status,
      'starts_at',event_row.starts_at,
      'ends_at',event_row.ends_at,
      'finished_at',event_row.finished_at,
      'seconds_remaining',greatest(0,ceil(extract(epoch from event_row.ends_at-clock_timestamp()))::integer),
      'placement',result_place,
      'medals_awarded',coalesce(result_medals,0),
      'racers',coalesce(racers_json,'[]'::jsonb)
    );
  else
    event_json:=null;
  end if;

  select coalesce(a.pet_slot_count,1) into max_entries
  from public.bf_care_active a where a.user_id=uid;
  max_entries:=coalesce(max_entries,1);
  select count(*)::integer into active_entries
  from public.bf_care_decathlon_racers r
  join public.bf_care_decathlon_events e on e.id=r.event_id
  where r.user_id=uid and r.place is null
    and e.status='running' and e.ends_at>clock_timestamp();
  select balance into medal_balance
  from public.bf_care_decathlon_medals where user_id=uid;

  return jsonb_build_object(
    'medal_balance',coalesce(medal_balance,0),
    'max_active_entries',max_entries,
    'active_entries',active_entries,
    'available_entries',greatest(0,max_entries-active_entries),
    'event',event_json,
    'server_time',clock_timestamp()
  );
end
$function$;

revoke all on function public.bf_care_decathlon(text,jsonb) from public, anon;
grant execute on function public.bf_care_decathlon(text,jsonb) to authenticated;
