begin;
set local lock_timeout='5s';

-- Coin ledger amounts are bigint; quest tracking must accept them without
-- narrowing or breaking Inbox gifts and other coin-award paths.
alter table public.bf_quest_events
  alter column amount type bigint using amount::bigint;

create or replace function public.bf_quest_record_event(
  p_user uuid,
  p_event_key text,
  p_event_kind text,
  p_dimension text,
  p_amount bigint,
  p_occurred_at timestamptz
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if p_user is null or p_event_key is null or p_event_kind is null
    or p_amount is null or p_amount<=0 then
    return;
  end if;
  insert into public.bf_quest_events(user_id,event_key,event_kind,dimension,amount,occurred_at)
  values(p_user,p_event_key,p_event_kind,coalesce(p_dimension,''),p_amount,
    coalesce(p_occurred_at,clock_timestamp()))
  on conflict(user_id,event_key) do nothing;
end $$;

revoke all on function public.bf_quest_record_event(uuid,text,text,text,bigint,timestamptz)
  from public,anon,authenticated;

commit;
