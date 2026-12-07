begin;

-- Raffle vouchers use the same reviewed custom-card request flow as Store and
-- level vouchers, but are issued only by the server-side weekly draw.
alter table public.bf_ranked_custom_requests
  drop constraint if exists bf_ranked_custom_requests_source_check,
  drop constraint if exists bf_ranked_custom_requests_check,
  drop constraint if exists bf_ranked_custom_requests_month_source_check;
alter table public.bf_ranked_custom_requests
  add constraint bf_ranked_custom_requests_source_check
    check (source in ('ranked','paid','level','raffle')),
  add constraint bf_ranked_custom_requests_month_source_check
    check (
      (source='ranked' and month is not null)
      or (source in ('paid','level','raffle') and month is null)
    );

create table public.bf_weekly_raffle_entries (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('daily','admin')),
  claim_day date,
  request_id uuid,
  gift_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  check (
    (source='daily' and claim_day is not null and request_id is not null and gift_id is null)
    or (source='admin' and claim_day is null and request_id is null and gift_id is not null)
  )
);
create unique index bf_weekly_raffle_daily_once
  on public.bf_weekly_raffle_entries(user_id,claim_day) where source='daily';
create unique index bf_weekly_raffle_request_once
  on public.bf_weekly_raffle_entries(user_id,request_id) where request_id is not null;
create index bf_weekly_raffle_draw_entries
  on public.bf_weekly_raffle_entries(week_start,id);
create index bf_weekly_raffle_user_entries
  on public.bf_weekly_raffle_entries(user_id,week_start);

create table public.bf_weekly_raffle_admin_gifts (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id),
  target_id uuid not null references public.profiles(id),
  week_start date not null,
  request_id uuid not null,
  quantity integer not null check (quantity between 1 and 1000),
  reason text not null check (length(reason) between 3 and 240),
  created_at timestamptz not null default clock_timestamp(),
  unique(actor_id,request_id)
);
alter table public.bf_weekly_raffle_entries
  add constraint bf_weekly_raffle_entry_gift_fk
  foreign key(gift_id) references public.bf_weekly_raffle_admin_gifts(id) on delete cascade;

create table public.bf_weekly_raffle_draws (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  total_tickets integer not null check (total_tickets >= 0),
  winner_id uuid references public.profiles(id) on delete set null,
  winning_entry_id uuid references public.bf_weekly_raffle_entries(id) on delete set null,
  voucher_id uuid references public.bf_ranked_custom_requests(id) on delete set null,
  drawn_at timestamptz not null default clock_timestamp()
);

alter table public.bf_weekly_raffle_entries enable row level security;
alter table public.bf_weekly_raffle_admin_gifts enable row level security;
alter table public.bf_weekly_raffle_draws enable row level security;
revoke all on public.bf_weekly_raffle_entries,public.bf_weekly_raffle_admin_gifts,public.bf_weekly_raffle_draws from public,anon,authenticated;

create or replace function public.bf_weekly_raffle_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  sampled_at timestamptz:=clock_timestamp();
  today_utc date;
  current_week date;
begin
  if uid is null then raise exception 'Sign in to view the weekly raffle';end if;
  today_utc:=(sampled_at at time zone 'UTC')::date;
  current_week:=date_trunc('week',sampled_at at time zone 'UTC')::date;
  return jsonb_build_object(
    'server_time',clock_timestamp(),
    'week_start',current_week,
    'week_end',current_week+7,
    'my_tickets',(select count(*) from public.bf_weekly_raffle_entries e where e.week_start=current_week and e.user_id=uid),
    'total_tickets',(select count(*) from public.bf_weekly_raffle_entries e where e.week_start=current_week),
    'daily_claimed',exists(
      select 1 from public.bf_weekly_raffle_entries e
      where e.user_id=uid and e.week_start=current_week and e.source='daily' and e.claim_day=today_utc
    ),
    'last_draw',(select jsonb_build_object(
      'week_start',d.week_start,'drawn_at',d.drawn_at,'total_tickets',d.total_tickets,
      'winner_username',p.username,'has_winner',(d.winner_id is not null)
    ) from public.bf_weekly_raffle_draws d
      left join public.profiles p on p.id=d.winner_id
      order by d.week_start desc limit 1),
    'paid_bundle_enabled',false,
    'paid_bundle_limit','once_per_week'
  );
end $$;
revoke all on function public.bf_weekly_raffle_state() from public,anon;
grant execute on function public.bf_weekly_raffle_state() to authenticated;

create or replace function public.bf_weekly_raffle_claim_daily(p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  sampled_at timestamptz:=clock_timestamp();
  today_utc date;
  current_week date;
  inserted_count integer;
begin
  if uid is null then raise exception 'Sign in to claim a raffle ticket';end if;
  if p_request is null then raise exception 'A claim request is required';end if;
  today_utc:=(sampled_at at time zone 'UTC')::date;
  current_week:=date_trunc('week',sampled_at at time zone 'UTC')::date;
  perform pg_advisory_xact_lock(hashtextextended('weekly-raffle-claim:'||uid::text||':'||today_utc::text,0));
  insert into public.bf_weekly_raffle_entries(week_start,user_id,source,claim_day,request_id)
  values(current_week,uid,'daily',today_utc,p_request)
  on conflict do nothing;
  get diagnostics inserted_count=row_count;
  return public.bf_weekly_raffle_state()||jsonb_build_object('claim_added',inserted_count=1);
end $$;
revoke all on function public.bf_weekly_raffle_claim_daily(uuid) from public,anon;
grant execute on function public.bf_weekly_raffle_claim_daily(uuid) to authenticated;

create or replace function public.bf_weekly_raffle_admin_gift(
  p_uid uuid,p_quantity integer,p_request uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  actor uuid:=auth.uid();
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'UTC')::date;
  gift_id uuid;
  existing public.bf_weekly_raffle_admin_gifts%rowtype;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
  if p_uid is null or p_request is null or p_quantity is null or p_quantity not between 1 and 1000
    or length(trim(coalesce(p_reason,''))) not between 3 and 240 then
    raise exception 'Choose a player, 1–1,000 tickets and a 3–240 character reason';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('weekly-raffle-gift:'||actor::text||':'||p_request::text,0));
  insert into public.bf_weekly_raffle_admin_gifts(actor_id,target_id,week_start,request_id,quantity,reason)
  values(actor,p_uid,current_week,p_request,p_quantity,trim(p_reason))
  on conflict(actor_id,request_id) do nothing
  returning id into gift_id;
  if gift_id is null then
    select * into existing from public.bf_weekly_raffle_admin_gifts
    where actor_id=actor and request_id=p_request;
    if existing.target_id<>p_uid or existing.quantity<>p_quantity or existing.reason<>trim(p_reason) then
      raise exception 'This gift request belongs to a different grant';
    end if;
    return jsonb_build_object('week_start',existing.week_start,'quantity',existing.quantity,'already_applied',true);
  end if;
  insert into public.bf_weekly_raffle_entries(week_start,user_id,source,gift_id)
  select current_week,p_uid,'admin',gift_id from generate_series(1,p_quantity);
  return jsonb_build_object('week_start',current_week,'quantity',p_quantity,'already_applied',false);
end $$;
revoke all on function public.bf_weekly_raffle_admin_gift(uuid,integer,uuid,text) from public,anon;
grant execute on function public.bf_weekly_raffle_admin_gift(uuid,integer,uuid,text) to authenticated;

create or replace function public.bf_weekly_raffle_settle()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'UTC')::date;
  due record;
  total integer;
  winner_id uuid;
  winning_entry uuid;
  voucher_id uuid;
  draw_id uuid;
  message_id uuid;
  settled integer:=0;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Service only';end if;
  for due in
    select e.week_start from public.bf_weekly_raffle_entries e
    where e.week_start<current_week
      and not exists(select 1 from public.bf_weekly_raffle_draws d where d.week_start=e.week_start)
    group by e.week_start order by e.week_start
  loop
    perform pg_advisory_xact_lock(hashtextextended('weekly-raffle-draw:'||due.week_start::text,0));
    if exists(select 1 from public.bf_weekly_raffle_draws d where d.week_start=due.week_start) then
      continue;
    end if;
    select count(*)::integer into total from public.bf_weekly_raffle_entries e where e.week_start=due.week_start;
    winner_id:=null;winning_entry:=null;voucher_id:=null;
    if total>0 then
      select e.id,e.user_id into winning_entry,winner_id
      from public.bf_weekly_raffle_entries e
      where e.week_start=due.week_start
      order by random() limit 1;
      insert into public.bf_ranked_custom_requests(user_id,month,source)
      values(winner_id,null,'raffle') returning id into voucher_id;
    end if;
    insert into public.bf_weekly_raffle_draws(week_start,total_tickets,winner_id,winning_entry_id,voucher_id)
    values(due.week_start,total,winner_id,winning_entry,voucher_id)
    returning id into draw_id;
    if winner_id is not null then
      insert into public.bf_inbox_messages(
        sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
      ) values(
        'Beast Fusion',draw_id,'player',winner_id,'You won the weekly raffle!',
        'A custom-card voucher has been added to your account. Open Ranked to propose your card.',
        '[]'::jsonb,jsonb_build_object('weekly_raffle_win',draw_id,'voucher_id',voucher_id),
        '/ranked#custom-card'
      ) returning id into message_id;
      insert into public.bf_inbox_recipients(user_id,message_id) values(winner_id,message_id);
    end if;
    settled:=settled+1;
  end loop;
  return jsonb_build_object('settled_weeks',settled);
end $$;
revoke all on function public.bf_weekly_raffle_settle() from public,anon,authenticated;
grant execute on function public.bf_weekly_raffle_settle() to service_role;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check check (
    action_path is null
    or action_path in ('/collection','/care','/minigames/care','/friends','/ranked#custom-card')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
  );

commit;
