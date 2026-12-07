begin;
set local lock_timeout = '5s';

create table public.bf_bible_prayer_inbox_reads (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null
);
alter table public.bf_bible_prayer_inbox_reads enable row level security;
revoke all on public.bf_bible_prayer_inbox_reads from public, anon, authenticated;

create function public.bf_bible_prayer_notification_state(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  last_seen timestamptz;
begin
  if p_user is null then
    raise exception 'Sign in to check prayer notifications';
  end if;
  select reads.last_seen_at into last_seen
  from public.bf_bible_prayer_inbox_reads reads
  where reads.user_id = p_user;
  return jsonb_build_object(
    'has_new',
    exists (
      select 1
      from public.bf_bible_prayer_requests request
      where request.user_id <> p_user
        and request.created_at > coalesce(last_seen, '-infinity'::timestamptz)
    )
  );
end;
$$;

create function public.bf_bible_prayer_mark_seen(p_user uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  seen_at timestamptz;
begin
  if p_user is null then
    raise exception 'Sign in to open the prayer inbox';
  end if;
  insert into public.bf_bible_prayer_inbox_reads as current_read(user_id, last_seen_at)
  values (p_user, clock_timestamp())
  on conflict (user_id) do update
    set last_seen_at = greatest(
      current_read.last_seen_at,
      excluded.last_seen_at
    )
  returning last_seen_at into seen_at;
  return seen_at;
end;
$$;

revoke all on function public.bf_bible_prayer_notification_state(uuid),
  public.bf_bible_prayer_mark_seen(uuid)
  from public, anon, authenticated;
grant execute on function public.bf_bible_prayer_notification_state(uuid),
  public.bf_bible_prayer_mark_seen(uuid)
  to service_role;

notify pgrst, 'reload schema';
commit;
