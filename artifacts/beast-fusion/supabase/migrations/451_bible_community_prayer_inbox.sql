begin;
set local lock_timeout = '5s';

create table public.bf_bible_prayer_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_text text not null check (length(btrim(request_text)) between 3 and 500),
  is_anonymous boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index bf_bible_prayer_requests_recent_idx
  on public.bf_bible_prayer_requests(created_at desc);
create index bf_bible_prayer_requests_owner_idx
  on public.bf_bible_prayer_requests(user_id, created_at desc);

create table public.bf_bible_prayer_acks (
  request_id uuid not null references public.bf_bible_prayer_requests(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (request_id, user_id)
);
create index bf_bible_prayer_acks_user_idx
  on public.bf_bible_prayer_acks(user_id, created_at desc);

alter table public.bf_bible_prayer_requests enable row level security;
alter table public.bf_bible_prayer_acks enable row level security;
create policy bf_bible_prayer_requests_own
  on public.bf_bible_prayer_requests for select to authenticated
  using (user_id = auth.uid());
create policy bf_bible_prayer_acks_own
  on public.bf_bible_prayer_acks for select to authenticated
  using (user_id = auth.uid());
revoke all on public.bf_bible_prayer_requests, public.bf_bible_prayer_acks from public, anon, authenticated;

create trigger bf_bible_prayer_request_profanity_guard
  before insert or update on public.bf_bible_prayer_requests
  for each row execute function public.bf_profanity_column_guard('request_text');

create function public.bf_bible_prayer_list(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'requests',
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', request.id,
          'text', request.request_text,
          'author_name', case when request.is_anonymous then 'Anonymous player' else coalesce(profile.username, 'Beast Fusion player') end,
          'anonymous', request.is_anonymous,
          'created_at', request.created_at,
          'prayer_count', (
            select count(*)::integer from public.bf_bible_prayer_acks ack
            where ack.request_id = request.id
          ),
          'prayed', exists (
            select 1 from public.bf_bible_prayer_acks ack
            where ack.request_id = request.id and ack.user_id = p_user
          ),
          'mine', request.user_id = p_user
        )
        order by request.created_at desc
      ),
      '[]'::jsonb
    )
  )
  from (
    select * from public.bf_bible_prayer_requests
    order by created_at desc
    limit 100
  ) request
  left join public.profiles profile on profile.id = request.user_id;
$$;

create function public.bf_bible_prayer_create(p_user uuid, p_text text, p_anonymous boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  request public.bf_bible_prayer_requests;
  normalized_text text := btrim(coalesce(p_text, ''));
begin
  if p_user is null or p_anonymous is null then
    raise exception 'Sign in and choose whether to post anonymously';
  end if;
  if length(normalized_text) not between 3 and 500 then
    raise exception 'Prayer requests must be between 3 and 500 characters';
  end if;

  perform 1 from public.profiles where id = p_user for update;
  if not found then
    raise exception 'Player profile was not found';
  end if;
  if (select count(*) from public.bf_bible_prayer_requests where user_id = p_user) >= 3 then
    raise exception 'Remove one of your existing requests before posting another';
  end if;

  insert into public.bf_bible_prayer_requests(user_id, request_text, is_anonymous)
  values (p_user, normalized_text, p_anonymous)
  returning * into request;

  return jsonb_build_object(
    'ok', true,
    'id', request.id,
    'text', request.request_text,
    'author_name', case when request.is_anonymous then 'Anonymous player'
      else coalesce((select username from public.profiles where id = p_user), 'Beast Fusion player') end,
    'anonymous', request.is_anonymous,
    'created_at', request.created_at,
    'prayer_count', 0,
    'prayed', false,
    'mine', true
  );
end;
$$;

create function public.bf_bible_prayer_react(p_user uuid, p_request uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user is null or p_active is null then
    raise exception 'Sign in and choose whether you prayed';
  end if;
  if not exists (select 1 from public.bf_bible_prayer_requests where id = p_request) then
    raise exception 'That prayer request is no longer available';
  end if;

  if p_active then
    insert into public.bf_bible_prayer_acks(request_id, user_id)
    values (p_request, p_user)
    on conflict (request_id, user_id) do nothing;
  else
    delete from public.bf_bible_prayer_acks
    where request_id = p_request and user_id = p_user;
  end if;

  return jsonb_build_object(
    'prayer_count', (select count(*)::integer from public.bf_bible_prayer_acks where request_id = p_request),
    'prayed', exists (
      select 1 from public.bf_bible_prayer_acks where request_id = p_request and user_id = p_user
    )
  );
end;
$$;

create function public.bf_bible_prayer_delete(p_user uuid, p_request uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user is null then
    raise exception 'Sign in to remove your request';
  end if;
  delete from public.bf_bible_prayer_requests
  where id = p_request and user_id = p_user;
end;
$$;

revoke all on function public.bf_bible_prayer_list(uuid),
  public.bf_bible_prayer_create(uuid, text, boolean),
  public.bf_bible_prayer_react(uuid, uuid, boolean),
  public.bf_bible_prayer_delete(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.bf_bible_prayer_list(uuid),
  public.bf_bible_prayer_create(uuid, text, boolean),
  public.bf_bible_prayer_react(uuid, uuid, boolean),
  public.bf_bible_prayer_delete(uuid, uuid)
  to service_role;

notify pgrst, 'reload schema';
commit;
