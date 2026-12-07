begin;

create table public.bf_web_push_subscriptions (
  endpoint text primary key check (length(endpoint) between 1 and 2048),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth_secret text not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  check (auth_secret ~ '^[A-Za-z0-9_-]{16,64}$')
);
create index bf_web_push_subscriptions_user on public.bf_web_push_subscriptions(user_id);
alter table public.bf_web_push_subscriptions enable row level security;
revoke all on public.bf_web_push_subscriptions from public, anon, authenticated;

create table public.bf_web_push_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.bf_inbox_messages(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default clock_timestamp(),
  locked_until timestamptz,
  unique(user_id, message_id)
);
create index bf_web_push_jobs_pending on public.bf_web_push_jobs(next_attempt_at, created_at)
  where attempts < 8;
alter table public.bf_web_push_jobs enable row level security;
revoke all on public.bf_web_push_jobs from public, anon, authenticated;

create or replace function public.bf_web_push_register(
  p_endpoint text,
  p_p256dh text,
  p_auth_secret text
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint !~ '^https://[^[:space:]]+$'
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$'
     or p_auth_secret is null or p_auth_secret !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'Invalid phone notification subscription';
  end if;
  insert into public.bf_web_push_subscriptions(endpoint,user_id,p256dh,auth_secret)
  values(p_endpoint,uid,p_p256dh,p_auth_secret)
  on conflict(endpoint) do update
    set user_id=excluded.user_id,p256dh=excluded.p256dh,auth_secret=excluded.auth_secret,updated_at=clock_timestamp();
end;
$$;
revoke all on function public.bf_web_push_register(text,text,text) from public,anon;
grant execute on function public.bf_web_push_register(text,text,text) to authenticated;

create or replace function public.bf_web_push_unregister(p_endpoint text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  delete from public.bf_web_push_subscriptions where endpoint=p_endpoint and user_id=uid;
end;
$$;
revoke all on function public.bf_web_push_unregister(text) from public,anon;
grant execute on function public.bf_web_push_unregister(text) to authenticated;

create or replace function public.bf_web_push_enqueue_inbox() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if exists(select 1 from public.bf_web_push_subscriptions where user_id=new.user_id) then
    insert into public.bf_web_push_jobs(user_id,message_id)
    values(new.user_id,new.message_id)
    on conflict(user_id,message_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.bf_web_push_enqueue_inbox() from public,anon,authenticated;
create trigger bf_web_push_inbox_insert
  after insert on public.bf_inbox_recipients
  for each row execute function public.bf_web_push_enqueue_inbox();

create or replace function public.bf_web_push_claim(p_limit integer default 20)
returns table(job_id uuid,subscriptions jsonb)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  return query
  with picked as (
    select j.id
    from public.bf_web_push_jobs j
    where j.attempts<8
      and j.next_attempt_at<=clock_timestamp()
      and (j.locked_until is null or j.locked_until<clock_timestamp())
    order by j.created_at
    limit greatest(1,least(coalesce(p_limit,20),100))
    for update skip locked
  ),
  claimed as (
    update public.bf_web_push_jobs j
      set attempts=j.attempts+1,locked_until=clock_timestamp()+interval '2 minutes'
    from picked
    where j.id=picked.id
    returning j.id,j.user_id
  )
  select c.id,
    coalesce(
      jsonb_agg(jsonb_build_object(
        'endpoint',s.endpoint,
        'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth_secret)
      )) filter (where s.endpoint is not null),
      '[]'::jsonb
    )
  from claimed c
  left join public.bf_web_push_subscriptions s on s.user_id=c.user_id
  group by c.id;
end;
$$;
revoke all on function public.bf_web_push_claim(integer) from public,anon,authenticated;
grant execute on function public.bf_web_push_claim(integer) to service_role;

create or replace function public.bf_web_push_finish(
  p_job_id uuid,
  p_delivered boolean,
  p_invalid_endpoints text[] default '{}'
) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare attempts integer;
begin
  delete from public.bf_web_push_subscriptions
  where endpoint=any(coalesce(p_invalid_endpoints,'{}'::text[]));
  if coalesce(p_delivered,false) then
    delete from public.bf_web_push_jobs where id=p_job_id;
    return;
  end if;
  update public.bf_web_push_jobs
    set locked_until=null,next_attempt_at=clock_timestamp()+interval '30 seconds'
    where id=p_job_id and attempts<8;
  delete from public.bf_web_push_jobs where id=p_job_id and attempts>=8;
end;
$$;
revoke all on function public.bf_web_push_finish(uuid,boolean,text[]) from public,anon,authenticated;
grant execute on function public.bf_web_push_finish(uuid,boolean,text[]) to service_role;

notify pgrst, 'reload schema';
commit;
