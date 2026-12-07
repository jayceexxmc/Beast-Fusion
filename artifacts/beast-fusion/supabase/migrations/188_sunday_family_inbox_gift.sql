begin;

-- The first delivery is the upcoming Sunday in the creator's time zone.
-- Store this once: reapplying the migration must not reset delivery history.
create table if not exists public.bf_sunday_gift_config(
  singleton boolean primary key default true check(singleton),
  first_sunday date not null default
    ((date_trunc('week',clock_timestamp() at time zone 'America/New_York')+interval '6 days')::date),
  check(extract(dow from first_sunday)=0)
);
insert into public.bf_sunday_gift_config(singleton) values(true) on conflict do nothing;

create table if not exists public.bf_sunday_gift_deliveries(
  sunday date primary key check(extract(dow from sunday)=0),
  message_id uuid unique references public.bf_inbox_messages(id) on delete set null,
  recipient_count integer not null check(recipient_count>=0),
  delivered_at timestamptz not null default clock_timestamp()
);
alter table public.bf_sunday_gift_config enable row level security;
alter table public.bf_sunday_gift_deliveries enable row level security;
revoke all on public.bf_sunday_gift_config,public.bf_sunday_gift_deliveries from public,anon,authenticated;

-- Only the server's service role can schedule gifts. The optional clock makes
-- Sunday boundaries and daylight-saving changes testable without changing time.
create or replace function public.bf_sunday_gifts_send(p_at timestamptz default clock_timestamp())
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  first_day date; latest_sunday date; due date; cutoff timestamptz;
  message uuid:=gen_random_uuid(); recipients integer;
begin
  if p_at is null then raise exception 'Delivery time is required'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('bf-sunday-family-gift',0)) then
    return jsonb_build_object('delivered',0,'busy',true);
  end if;
  select first_sunday into first_day from public.bf_sunday_gift_config where singleton;
  if not found then raise exception 'Sunday gifts are not configured'; end if;
  latest_sunday:=(p_at at time zone 'America/New_York')::date;
  latest_sunday:=latest_sunday-extract(dow from latest_sunday)::integer;
  select day::date into due
    from generate_series(first_day::timestamp,latest_sunday::timestamp,interval '7 days') day
    where not exists(select 1 from public.bf_sunday_gift_deliveries d where d.sunday=day::date)
    order by day limit 1;
  if due is null then return jsonb_build_object('delivered',0); end if;
  -- A delayed/retried Sunday may catch up, but cannot reward profiles created
  -- after that Sunday's end. Recipients are snapshotted once, atomically.
  cutoff:=least(p_at,(due+1)::timestamp at time zone 'America/New_York');
  insert into public.bf_inbox_messages(
    id,sender_name,request_id,audience,title,body,gifts,request_payload
  ) values(
    message,'The Crespo Family',message,'all','Have a Blessed Sunday!',
    'We pray that you have a Blessed day today and forever always - The Crespo Family',
    '[{"kind":"coins","quantity":2000,"name":"Coins"}]'::jsonb,
    jsonb_build_object('sunday_family_gift',due,'timezone','America/New_York')
  );
  insert into public.bf_inbox_recipients(user_id,message_id)
    select id,message from public.profiles where created_at<=cutoff;
  get diagnostics recipients=row_count;
  insert into public.bf_sunday_gift_deliveries(sunday,message_id,recipient_count,delivered_at)
    values(due,message,recipients,p_at);
  return jsonb_build_object('delivered',1,'sunday',due,'recipients',recipients,'message_id',message);
end $$;
revoke all on function public.bf_sunday_gifts_send(timestamptz) from public,anon,authenticated;
grant execute on function public.bf_sunday_gifts_send(timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
