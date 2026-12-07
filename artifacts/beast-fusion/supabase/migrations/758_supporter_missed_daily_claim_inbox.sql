begin;

create table public.bf_supporter_missed_claim_policy (
  singleton boolean primary key default true check (singleton),
  eligible_from date not null
);
insert into public.bf_supporter_missed_claim_policy(singleton,eligible_from)
values (true,(clock_timestamp() at time zone 'America/New_York')::date)
on conflict (singleton) do nothing;

create table public.bf_supporter_missed_claim_deliveries (
  user_id uuid not null references public.profiles(id) on delete cascade,
  claim_date date not null,
  message_id uuid unique references public.bf_inbox_messages(id) on delete set null,
  delivered_at timestamptz not null default clock_timestamp(),
  primary key(user_id,claim_date)
);
create index bf_supporter_missed_claim_deliveries_date
  on public.bf_supporter_missed_claim_deliveries(claim_date,user_id);

alter table public.bf_supporter_missed_claim_policy enable row level security;
alter table public.bf_supporter_missed_claim_deliveries enable row level security;
revoke all on public.bf_supporter_missed_claim_policy,
  public.bf_supporter_missed_claim_deliveries from public,anon,authenticated;

-- Deliver fixed, claimable Inbox gifts for eligible Eastern dates with no
-- Supporter claim. The ledger and Inbox message commit in the same transaction,
-- so worker retries and multiple API instances cannot send a duplicate.
create or replace function public.bf_supporter_missed_claims_send(
  p_at timestamptz default clock_timestamp()
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  today_eastern date;
  first_eligible_date date;
  missed record;
  message uuid;
  request uuid;
  inserted integer;
  delivered integer:=0;
begin
  if p_at is null then raise exception 'Delivery time is required'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('supporter-missed-claims',0)) then
    return jsonb_build_object('delivered',0,'busy',true);
  end if;

  today_eastern:=(p_at at time zone 'America/New_York')::date;
  select policy.eligible_from into first_eligible_date
  from public.bf_supporter_missed_claim_policy policy where policy.singleton;
  if not found then raise exception 'Supporter missed-claim policy is not configured'; end if;

  for missed in
    select candidate.user_id,candidate.claim_date
    from (
      select distinct e.user_id,days.claim_day::date as claim_date
      from public.bf_supporter_entitlements e
      cross join lateral generate_series(
        greatest(first_eligible_date,(e.granted_at at time zone 'America/New_York')::date)::timestamp,
        least(
          today_eastern-1,
          ((e.expires_at-interval '1 microsecond') at time zone 'America/New_York')::date
        )::timestamp,
        interval '1 day'
      ) as days(claim_day)
    ) candidate
    where not exists (
      select 1 from public.bf_supporter_daily_claims c
      where c.user_id=candidate.user_id and c.claim_date=candidate.claim_date
    )
    and not exists (
      select 1 from public.bf_supporter_missed_claim_deliveries d
      where d.user_id=candidate.user_id and d.claim_date=candidate.claim_date
    )
    order by candidate.claim_date,candidate.user_id
    limit 1000
  loop
    insert into public.bf_supporter_missed_claim_deliveries(user_id,claim_date)
      values(missed.user_id,missed.claim_date)
      on conflict(user_id,claim_date) do nothing;
    get diagnostics inserted=row_count;
    if inserted=0 then continue; end if;

    message:=gen_random_uuid();
    request:=md5('supporter-missed:'||missed.user_id::text||':'||missed.claim_date::text)::uuid;
    insert into public.bf_inbox_messages(
      id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,sent_at
    ) values (
      message,
      'Beast Fusion',
      request,
      'player',
      missed.user_id,
      'Your Supporter stipend is ready',
      format(
        'You missed your 2,000-coin Supporter stipend for %s. Claim the fixed coin gift from your Inbox.',
        to_char(missed.claim_date,'FMMonth FMDD, YYYY')
      ),
      '[{"kind":"coins","quantity":2000,"name":"Coins"}]'::jsonb,
      jsonb_build_object('type','supporter_missed_daily_claim','claim_date',missed.claim_date),
      p_at
    );
    insert into public.bf_inbox_recipients(user_id,message_id)
      values(missed.user_id,message);
    update public.bf_supporter_missed_claim_deliveries
      set message_id=message,delivered_at=p_at
      where user_id=missed.user_id and claim_date=missed.claim_date;
    delivered:=delivered+1;
  end loop;

  return jsonb_build_object(
    'delivered',delivered,
    'eligible_from',first_eligible_date,
    'as_of_date',today_eastern
  );
end
$$;

revoke all on function public.bf_supporter_missed_claims_send(timestamptz)
  from public,anon,authenticated;
grant execute on function public.bf_supporter_missed_claims_send(timestamptz)
  to service_role;

notify pgrst,'reload schema';
commit;
