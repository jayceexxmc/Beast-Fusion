begin;

-- Coin purchases stay in-game (no Whop checkout). Store a purchase's ticket
-- weight in one row so large batches do not create one database row per ticket.
alter table public.bf_weekly_raffle_entries
  add column if not exists ticket_count bigint not null default 1;
alter table public.bf_weekly_raffle_entries
  drop constraint if exists bf_weekly_raffle_entries_check,
  drop constraint if exists bf_weekly_raffle_entries_source_check;
alter table public.bf_weekly_raffle_entries
  add constraint bf_weekly_raffle_entries_source_check
    check (source in ('daily','admin','coin')),
  add constraint bf_weekly_raffle_entries_check
    check (
      ticket_count > 0
      and (
        (source='daily' and claim_day is not null and request_id is not null and gift_id is null and ticket_count=1)
        or (source='coin' and claim_day is null and request_id is not null and gift_id is null)
        or (source='admin' and claim_day is null and request_id is null and gift_id is not null)
      )
    );

alter table public.bf_weekly_raffle_draws
  alter column total_tickets type bigint using total_tickets::bigint;

alter table public.bf_coin_events
  drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events
  add constraint bf_coin_events_kind_check
    check (kind = any(array[
      'match','level','hourly','daily','crate','minigame','care','admin',
      'paid_store','bible','market','trade','supporter','raffle'
    ]::text[]));

create table if not exists public.bf_weekly_raffle_public_totals (
  week_start date primary key,
  total_tickets bigint not null default 0 check (total_tickets >= 0),
  refreshed_at timestamptz not null default clock_timestamp()
);
alter table public.bf_weekly_raffle_public_totals enable row level security;
revoke all on public.bf_weekly_raffle_public_totals from public,anon,authenticated;

create or replace function public.bf_weekly_raffle_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  sampled_at timestamptz:=clock_timestamp();
  today_utc date;
  current_week date;
  public_total bigint;
  public_refreshed_at timestamptz;
begin
  if uid is null then raise exception 'Sign in to view the weekly raffle';end if;
  today_utc:=(sampled_at at time zone 'UTC')::date;
  current_week:=date_trunc('week',sampled_at at time zone 'UTC')::date;

  select c.total_tickets,c.refreshed_at
    into public_total,public_refreshed_at
  from public.bf_weekly_raffle_public_totals c
  where c.week_start=current_week;
  if not found or public_refreshed_at<=sampled_at-interval '8 hours' then
    perform pg_advisory_xact_lock(hashtextextended('weekly-raffle-public-total:'||current_week::text,0));
    select c.total_tickets,c.refreshed_at
      into public_total,public_refreshed_at
    from public.bf_weekly_raffle_public_totals c
    where c.week_start=current_week;
    if not found or public_refreshed_at<=sampled_at-interval '8 hours' then
      select coalesce(sum(e.ticket_count),0)::bigint
        into public_total
      from public.bf_weekly_raffle_entries e
      where e.week_start=current_week;
      public_refreshed_at:=sampled_at;
      insert into public.bf_weekly_raffle_public_totals(week_start,total_tickets,refreshed_at)
      values(current_week,public_total,public_refreshed_at)
      on conflict(week_start) do update
        set total_tickets=excluded.total_tickets,refreshed_at=excluded.refreshed_at;
    end if;
  end if;

  return jsonb_build_object(
    'server_time',sampled_at,
    'week_start',current_week,
    'week_end',current_week+7,
    'my_tickets',(select coalesce(sum(e.ticket_count),0)::bigint
      from public.bf_weekly_raffle_entries e
      where e.week_start=current_week and e.user_id=uid),
    'total_tickets',public_total,
    'public_total_updated_at',public_refreshed_at,
    'coin_purchase_enabled',true,
    'coin_ticket_price',10,
    'coin_ticket_max_batch',10000,
    'daily_claimed',exists(
      select 1 from public.bf_weekly_raffle_entries e
      where e.user_id=uid and e.week_start=current_week and e.source='daily' and e.claim_day=today_utc
    ),
    'last_draw',(select jsonb_build_object(
      'week_start',d.week_start,'drawn_at',d.drawn_at,'total_tickets',d.total_tickets,
      'winner_username',p.username,'has_winner',(d.winner_id is not null)
    ) from public.bf_weekly_raffle_draws d
      left join public.profiles p on p.id=d.winner_id
      order by d.week_start desc limit 1)
  );
end $$;
revoke all on function public.bf_weekly_raffle_state() from public,anon;
grant execute on function public.bf_weekly_raffle_state() to authenticated;

create or replace function public.bf_weekly_raffle_buy_tickets(p_request uuid,p_quantity integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  sampled_at timestamptz:=clock_timestamp();
  current_week date;
  existing public.bf_weekly_raffle_entries%rowtype;
  cost bigint;
  balance_after bigint;
begin
  if uid is null then raise exception 'Sign in to buy raffle tickets';end if;
  if p_request is null then raise exception 'A purchase request is required';end if;
  if p_quantity is null or p_quantity not between 1 and 10000 then
    raise exception 'Choose between 1 and 10,000 tickets per purchase';
  end if;
  current_week:=date_trunc('week',sampled_at at time zone 'UTC')::date;
  cost:=p_quantity::bigint*10;

  perform pg_advisory_xact_lock(hashtextextended('weekly-raffle-buy:'||uid::text||':'||p_request::text,0));
  select * into existing from public.bf_weekly_raffle_entries e
    where e.user_id=uid and e.request_id=p_request for update;
  if found then
    if existing.source<>'coin' or existing.ticket_count<>p_quantity then
      raise exception 'This request ID was already used for another raffle action';
    end if;
    select w.balance into balance_after from public.bf_wallets w where w.user_id=uid;
    return public.bf_weekly_raffle_state()||jsonb_build_object(
      'tickets_added',existing.ticket_count,
      'coins_spent',existing.ticket_count*10,
      'wallet_balance',coalesce(balance_after,0),
      'purchase_week',existing.week_start,
      'already_applied',true
    );
  end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:'||uid::text,0));
  insert into public.bf_wallets(user_id) values(uid) on conflict(user_id) do nothing;
  update public.bf_wallets
    set balance=balance-cost,updated_at=clock_timestamp()
    where user_id=uid and balance>=cost
    returning balance into balance_after;
  if not found then
    raise exception 'You need % coins for % raffle ticket(s)',cost,p_quantity;
  end if;

  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(
    uid,'weekly-raffle-ticket:'||p_request::text,'raffle',-cost,
    jsonb_build_object('activity','coin_ticket_purchase','tickets',p_quantity,
      'unit_cost',10,'week_start',current_week)
  );
  insert into public.bf_weekly_raffle_entries(
    week_start,user_id,source,request_id,ticket_count
  ) values(current_week,uid,'coin',p_request,p_quantity);

  return public.bf_weekly_raffle_state()||jsonb_build_object(
    'tickets_added',p_quantity,
    'coins_spent',cost,
    'wallet_balance',balance_after,
    'purchase_week',current_week,
    'already_applied',false
  );
end $$;
revoke all on function public.bf_weekly_raffle_buy_tickets(uuid,integer) from public,anon;
grant execute on function public.bf_weekly_raffle_buy_tickets(uuid,integer) to authenticated;

create or replace function public.bf_weekly_raffle_settle()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'UTC')::date;
  due record;
  total bigint;
  winning_ticket bigint;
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
    select coalesce(sum(e.ticket_count),0)::bigint into total
    from public.bf_weekly_raffle_entries e where e.week_start=due.week_start;
    winner_id:=null;winning_entry:=null;voucher_id:=null;
    if total>0 then
      winning_ticket:=floor(random()*total::double precision)::bigint+1;
      select weighted.id,weighted.user_id into winning_entry,winner_id
      from (
        select e.id,e.user_id,
          sum(e.ticket_count) over(order by e.created_at,e.id) as ticket_end
        from public.bf_weekly_raffle_entries e
        where e.week_start=due.week_start
      ) weighted
      where weighted.ticket_end>=winning_ticket
      order by weighted.ticket_end
      limit 1;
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

commit;
