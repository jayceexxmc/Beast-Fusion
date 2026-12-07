begin;

create table if not exists public.bf_fusion_founder_art_jobs (
  identity text primary key,
  card_id uuid not null references public.cards(id) on delete cascade,
  owner_id uuid not null,
  source_image_path text not null,
  status text not null default 'pending' check (status in ('pending', 'processing', 'done')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (identity ~ '^fusion:[0-9a-f]{64}$')
);
alter table public.bf_fusion_founder_art_jobs enable row level security;
revoke all on public.bf_fusion_founder_art_jobs from public, anon, authenticated;
grant all on public.bf_fusion_founder_art_jobs to service_role;

create or replace function public.bf_is_generated_fusion_art_path(
  p_owner_id uuid,
  p_card_id uuid,
  p_image_path text
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_owner_id is not null
    and p_card_id is not null
    and p_image_path is not null
    and (
      p_image_path = p_owner_id::text || '/reward-fusions/' || p_card_id::text || '.jpg'
      or p_image_path ~ (
        '^' || p_owner_id::text ||
        '/fusions/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$'
      )
    );
$$;
revoke all on function public.bf_is_generated_fusion_art_path(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.bf_fusion_founder_art_enqueue()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.category is distinct from 'Fusion'
    or coalesce(new.discovery_identity, '') !~ '^fusion:[0-9a-f]{64}$'
    or new.shared_image_path is not null
    or not public.bf_is_generated_fusion_art_path(new.owner_id, new.id, new.image_path)
    or exists (
      select 1 from public.bf_shared_defaults s
      where s.identity = new.discovery_identity and s.image_path is not null
    ) then
    return new;
  end if;

  insert into public.bf_fusion_founder_art_jobs as current_job(identity, card_id, owner_id, source_image_path)
  values (new.discovery_identity, new.id, new.owner_id, new.image_path)
  on conflict (identity) do update
  set card_id = excluded.card_id,
      owner_id = excluded.owner_id,
      source_image_path = excluded.source_image_path,
      status = 'pending',
      attempts = 0,
      next_attempt_at = clock_timestamp(),
      claimed_at = null,
      updated_at = clock_timestamp()
  where current_job.status <> 'processing'
    and not exists (
      select 1 from public.bf_shared_defaults s
      where s.identity = excluded.identity and s.image_path is not null
    );
  return new;
end;
$$;
revoke all on function public.bf_fusion_founder_art_enqueue() from public, anon, authenticated;

drop trigger if exists bf_fusion_founder_art_enqueue on public.cards;
create trigger bf_fusion_founder_art_enqueue
after insert or update of image_path on public.cards
for each row execute function public.bf_fusion_founder_art_enqueue();

-- When shared generated art is attached, remove only the matching generated
-- private copy. Player-uploaded art uses a different path and is never cleared.
create or replace function public.bf_reward_fusion_art_prefer_approved()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.shared_image_path is not null
    and new.shared_image_path is distinct from old.shared_image_path
    and (
      old.image_path = old.owner_id::text || '/reward-fusions/' || old.id::text || '.jpg'
      or old.image_path ~ (
        '^' || old.owner_id::text ||
        '/fusions/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$'
      )
    ) then
    new.image_path := null;
    new.crop_x := 50;
    new.crop_y := 50;
  end if;
  return new;
end;
$$;

create or replace function public.bf_fusion_founder_art_claim(p_limit integer default 2)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  update public.bf_fusion_founder_art_jobs j
  set status = 'done', claimed_at = null, updated_at = clock_timestamp()
  where j.status <> 'done'
    and (
      exists (
        select 1 from public.bf_shared_defaults s
        where s.identity = j.identity and s.image_path is not null
      )
      or not exists (
        select 1 from public.cards c
        where c.id = j.card_id
          and c.owner_id = j.owner_id
          and c.category = 'Fusion'
          and c.discovery_identity = j.identity
          and c.image_path = j.source_image_path
          and c.shared_image_path is null
          and public.bf_is_generated_fusion_art_path(c.owner_id, c.id, c.image_path)
      )
    );

  with candidates as (
    select j.identity
    from public.bf_fusion_founder_art_jobs j
    join public.cards c
      on c.id = j.card_id
      and c.owner_id = j.owner_id
      and c.category = 'Fusion'
      and c.discovery_identity = j.identity
      and c.image_path = j.source_image_path
      and c.shared_image_path is null
    left join public.bf_shared_defaults s on s.identity = j.identity
    where s.image_path is null
      and public.bf_is_generated_fusion_art_path(c.owner_id, c.id, c.image_path)
      and (
        (j.status = 'pending' and j.next_attempt_at <= clock_timestamp())
        or (j.status = 'processing' and j.claimed_at < clock_timestamp() - interval '15 minutes')
      )
    order by j.created_at, j.identity
    for update of j skip locked
    limit least(greatest(coalesce(p_limit, 2), 1), 5)
  ), updated as (
    update public.bf_fusion_founder_art_jobs j
    set status = 'processing',
        attempts = j.attempts + 1,
        claimed_at = clock_timestamp(),
        updated_at = clock_timestamp()
    from candidates x
    where j.identity = x.identity
    returning j.identity, j.card_id, j.owner_id, j.source_image_path, j.attempts
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'identity', updated.identity,
        'card_id', updated.card_id,
        'owner_id', updated.owner_id,
        'source_image_path', updated.source_image_path,
        'attempt', updated.attempts
      )
      order by updated.identity
    ),
    '[]'::jsonb
  )
  into claimed
  from updated;

  return claimed;
end;
$$;
revoke all on function public.bf_fusion_founder_art_claim(integer) from public, anon, authenticated;
grant execute on function public.bf_fusion_founder_art_claim(integer) to service_role;

create or replace function public.bf_fusion_founder_art_publish(
  p_identity text,
  p_card_id uuid,
  p_owner_id uuid,
  p_source_image_path text,
  p_shared_image_path text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  founder_name text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_identity is null
    or p_card_id is null
    or p_owner_id is null
    or p_source_image_path is null
    or p_shared_image_path is null
    or p_identity !~ '^fusion:[0-9a-f]{64}$'
    or p_shared_image_path is distinct from 'fusion-founders/' || substring(p_identity from 8) || '.jpg' then
    raise exception 'Invalid shared fusion artwork path';
  end if;

  select c.name into founder_name
  from public.bf_fusion_founder_art_jobs j
  join public.cards c on c.id = j.card_id
  where j.identity = p_identity
    and j.card_id = p_card_id
    and j.owner_id = p_owner_id
    and j.source_image_path = p_source_image_path
    and j.status = 'processing'
    and c.category = 'Fusion'
    and c.discovery_identity = p_identity
    and c.owner_id = p_owner_id
    and c.image_path = p_source_image_path
    and c.shared_image_path is null
    and public.bf_is_generated_fusion_art_path(c.owner_id, c.id, c.image_path)
  for update of j;

  if not found then
    update public.bf_fusion_founder_art_jobs
    set status = 'done', claimed_at = null, updated_at = clock_timestamp()
    where identity = p_identity and card_id = p_card_id and status = 'processing';
    return false;
  end if;

  insert into public.bf_shared_defaults as existing(identity, name, image_path)
  values (p_identity, founder_name, p_shared_image_path)
  on conflict (identity) do update
  set image_path = coalesce(existing.image_path, excluded.image_path),
      updated_at = case
        when existing.image_path is null then clock_timestamp()
        else existing.updated_at
      end
  where existing.image_path is null;

  update public.bf_fusion_founder_art_jobs
  set status = 'done', claimed_at = null, updated_at = clock_timestamp()
  where identity = p_identity;
  return true;
end;
$$;
revoke all on function public.bf_fusion_founder_art_publish(text, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.bf_fusion_founder_art_publish(text, uuid, uuid, text, text) to service_role;

create or replace function public.bf_fusion_founder_art_retry(p_identity text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  update public.bf_fusion_founder_art_jobs
  set status = 'pending',
      claimed_at = null,
      next_attempt_at = clock_timestamp()
        + make_interval(secs => least(3600, 30 * power(2, least(greatest(attempts - 1, 0), 7))::integer)),
      updated_at = clock_timestamp()
  where identity = p_identity and status = 'processing';
end;
$$;
revoke all on function public.bf_fusion_founder_art_retry(text) from public, anon, authenticated;
grant execute on function public.bf_fusion_founder_art_retry(text) to service_role;

-- Existing Fusion Lab and reward-generated images are safe to publish only
-- when their owner-scoped paths match the Cloudflare generator's exact format.
insert into public.bf_fusion_founder_art_jobs(identity, card_id, owner_id, source_image_path)
select distinct on (c.discovery_identity)
  c.discovery_identity, c.id, c.owner_id, c.image_path
from public.cards c
left join public.bf_shared_defaults s on s.identity = c.discovery_identity
where c.category = 'Fusion'
  and c.discovery_identity ~ '^fusion:[0-9a-f]{64}$'
  and c.shared_image_path is null
  and s.image_path is null
  and public.bf_is_generated_fusion_art_path(c.owner_id, c.id, c.image_path)
order by c.discovery_identity, c.created_at, c.id
on conflict (identity) do nothing;

commit;
