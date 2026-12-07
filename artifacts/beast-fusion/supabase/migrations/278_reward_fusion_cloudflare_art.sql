begin;

create table if not exists public.bf_reward_fusion_art_jobs (
  card_id uuid primary key references public.cards(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'processing', 'done')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default clock_timestamp(),
  claimed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.bf_reward_fusion_art_jobs enable row level security;
revoke all on public.bf_reward_fusion_art_jobs from public, anon, authenticated;
grant all on public.bf_reward_fusion_art_jobs to service_role;

create or replace function public.bf_queue_reward_fusion_art()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.category is distinct from 'Fusion'
    or new.recipe->>'reward' is null
    or new.image_path is not null
    or new.shared_image_path is not null
    or jsonb_typeof(new.recipe->'ingredients') is distinct from 'array' then
    return new;
  end if;

  if jsonb_array_length(new.recipe->'ingredients') not between 2 and 3 then
    return new;
  end if;
  if exists (
    select 1
    from jsonb_array_elements(new.recipe->'ingredients') as ingredients(value)
    where nullif(trim(ingredients.value->>'name'), '') is null
  ) then
    return new;
  end if;

  insert into public.bf_reward_fusion_art_jobs(card_id)
  values (new.id)
  on conflict (card_id) do nothing;
  return new;
end;
$$;
revoke all on function public.bf_queue_reward_fusion_art() from public, anon, authenticated;

create trigger bf_queue_reward_fusion_art
after insert on public.cards
for each row execute function public.bf_queue_reward_fusion_art();

-- Rewarded copies use private generated art until an admin-approved shared
-- image is assigned. A later approval must take precedence over this auto-art,
-- without clearing a player's own uploaded image.
create or replace function public.bf_reward_fusion_art_prefer_approved()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.shared_image_path is not null
    and new.shared_image_path is distinct from old.shared_image_path
    and old.image_path = old.owner_id::text || '/reward-fusions/' || old.id::text || '.jpg' then
    new.image_path := null;
    new.crop_x := 50;
    new.crop_y := 50;
  end if;
  return new;
end;
$$;
revoke all on function public.bf_reward_fusion_art_prefer_approved() from public, anon, authenticated;

create trigger bf_reward_fusion_art_prefer_approved
before update of shared_image_path on public.cards
for each row execute function public.bf_reward_fusion_art_prefer_approved();

create or replace function public.bf_reward_fusion_art_claim(p_limit integer default 1)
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

  with candidates as (
    select j.card_id
    from public.bf_reward_fusion_art_jobs j
    join public.cards c on c.id = j.card_id
    where (
        (j.status = 'pending' and j.next_attempt_at <= clock_timestamp())
        or (j.status = 'processing' and j.claimed_at < clock_timestamp() - interval '15 minutes')
      )
      and c.category = 'Fusion'
      and c.recipe->>'reward' is not null
      and c.image_path is null
      and c.shared_image_path is null
      and case
        when jsonb_typeof(c.recipe->'ingredients') = 'array'
          then jsonb_array_length(c.recipe->'ingredients') between 2 and 3
        else false
      end
      and not exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(c.recipe->'ingredients') = 'array'
            then c.recipe->'ingredients' else '[]'::jsonb end
        ) as ingredients(value)
        where nullif(trim(ingredients.value->>'name'), '') is null
      )
    order by j.created_at, j.card_id
    for update of j skip locked
    limit least(greatest(coalesce(p_limit, 1), 1), 5)
  ), updated as (
    update public.bf_reward_fusion_art_jobs j
    set status = 'processing',
        attempts = j.attempts + 1,
        claimed_at = clock_timestamp(),
        updated_at = clock_timestamp()
    from candidates x
    where j.card_id = x.card_id
    returning j.card_id, j.attempts
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'card_id', c.id,
        'owner_id', c.owner_id,
        'ingredients', (
          select jsonb_agg(trim(ingredient->>'name') order by ordinality)
          from jsonb_array_elements(c.recipe->'ingredients') with ordinality as parts(ingredient, ordinality)
        ),
        'attempt', updated.attempts
      )
      order by updated.card_id
    ),
    '[]'::jsonb
  )
  into claimed
  from updated
  join public.cards c on c.id = updated.card_id;

  return claimed;
end;
$$;
revoke all on function public.bf_reward_fusion_art_claim(integer) from public, anon, authenticated;
grant execute on function public.bf_reward_fusion_art_claim(integer) to service_role;

create or replace function public.bf_reward_fusion_art_attach(
  p_card_id uuid,
  p_owner_id uuid,
  p_image_path text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  attached boolean := false;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_card_id is null or p_owner_id is null
    or p_image_path is distinct from (p_owner_id::text || '/reward-fusions/' || p_card_id::text || '.jpg') then
    raise exception 'Invalid generated artwork path';
  end if;

  update public.cards c
  set image_path = p_image_path, crop_x = 50, crop_y = 50
  where c.id = p_card_id
    and c.owner_id = p_owner_id
    and c.category = 'Fusion'
    and c.recipe->>'reward' is not null
    and c.image_path is null
    and c.shared_image_path is null
    and exists (
      select 1 from public.bf_reward_fusion_art_jobs j
      where j.card_id = c.id and j.status = 'processing'
    )
  returning true into attached;

  if coalesce(attached, false) then
    update public.bf_reward_fusion_art_jobs
    set status = 'done', claimed_at = null, updated_at = clock_timestamp()
    where card_id = p_card_id;
    return true;
  end if;

  if exists (
    select 1 from public.cards c
    where c.id = p_card_id
      and (c.category is distinct from 'Fusion'
        or c.recipe->>'reward' is null
        or c.image_path is not null
        or c.shared_image_path is not null)
  ) then
    update public.bf_reward_fusion_art_jobs
    set status = 'done', claimed_at = null, updated_at = clock_timestamp()
    where card_id = p_card_id;
  elsif exists (select 1 from public.cards where id = p_card_id) then
    -- The card may have moved to a different owner while art was generating.
    -- Requeue it so the next attempt uses the current owner's private path.
    update public.bf_reward_fusion_art_jobs
    set status = 'pending', claimed_at = null, next_attempt_at = clock_timestamp(), updated_at = clock_timestamp()
    where card_id = p_card_id;
  end if;
  return false;
end;
$$;
revoke all on function public.bf_reward_fusion_art_attach(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.bf_reward_fusion_art_attach(uuid, uuid, text) to service_role;

create or replace function public.bf_reward_fusion_art_retry(p_card_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  update public.bf_reward_fusion_art_jobs
  set status = 'pending',
      claimed_at = null,
      next_attempt_at = clock_timestamp()
        + make_interval(secs => least(3600, 30 * power(2, least(greatest(attempts - 1, 0), 7))::integer)),
      updated_at = clock_timestamp()
  where card_id = p_card_id and status = 'processing';
end;
$$;
revoke all on function public.bf_reward_fusion_art_retry(uuid) from public, anon, authenticated;
grant execute on function public.bf_reward_fusion_art_retry(uuid) to service_role;

-- Backfill any existing artless, reward-tagged fusions; this query currently
-- finds one Mythic Triad reward in the live catalog.
insert into public.bf_reward_fusion_art_jobs(card_id)
select c.id
from public.cards c
where c.category = 'Fusion'
  and c.recipe->>'reward' is not null
  and c.image_path is null
  and c.shared_image_path is null
  and case
    when jsonb_typeof(c.recipe->'ingredients') = 'array'
      then jsonb_array_length(c.recipe->'ingredients') between 2 and 3
    else false
  end
  and not exists (
    select 1
    from jsonb_array_elements(
      case when jsonb_typeof(c.recipe->'ingredients') = 'array'
        then c.recipe->'ingredients' else '[]'::jsonb end
    ) as ingredients(value)
    where nullif(trim(ingredients.value->>'name'), '') is null
  )
on conflict (card_id) do nothing;

commit;
