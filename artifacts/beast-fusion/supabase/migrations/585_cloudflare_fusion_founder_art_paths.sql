begin;

-- Fusion Lab now stores generated art under owner/fusions/generated/<request>.jpg.
-- Keep the original generated/reward paths working as well.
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
      or p_image_path ~ (
        '^' || p_owner_id::text ||
        '/fusions/generated/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$'
      )
    );
$$;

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
      or old.image_path ~ (
        '^' || old.owner_id::text ||
        '/fusions/generated/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$'
      )
    ) then
    new.image_path := null;
    new.crop_x := 50;
    new.crop_y := 50;
  end if;
  return new;
end;
$$;

-- Queue generated cards created before this allowlist fix.
insert into public.bf_fusion_founder_art_jobs as current_job(
  identity,card_id,owner_id,source_image_path
)
select distinct on (c.discovery_identity)
  c.discovery_identity,c.id,c.owner_id,c.image_path
from public.cards c
left join public.bf_shared_defaults s on s.identity=c.discovery_identity
where c.category='Fusion'
  and c.discovery_identity ~ '^fusion:[0-9a-f]{64}$'
  and c.shared_image_path is null
  and s.image_path is null
  and public.bf_is_generated_fusion_art_path(c.owner_id,c.id,c.image_path)
order by c.discovery_identity,c.created_at,c.id
on conflict(identity) do update
set card_id=excluded.card_id,
    owner_id=excluded.owner_id,
    source_image_path=excluded.source_image_path,
    status='pending',
    attempts=0,
    next_attempt_at=clock_timestamp(),
    claimed_at=null,
    updated_at=clock_timestamp()
where current_job.status<>'processing'
  and not exists(
    select 1 from public.bf_shared_defaults s
    where s.identity=excluded.identity and s.image_path is not null
  );

-- A newly published shared image changes the daily feed's resolved art even
-- though its card metadata was already present. Bump the subscribed row so
-- clients refetch immediately instead of waiting for the polling interval.
create or replace function public.bf_daily_fusion_feed_art_revision()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  day_start timestamptz;
begin
  if tg_op='UPDATE' and new.image_path is not distinct from old.image_path then
    return new;
  end if;

  day_start:=(date_trunc('day',statement_timestamp() at time zone 'America/New_York') at time zone 'America/New_York');
  update public.bf_daily_fusion_feed feed
  set reaction_revision=feed.reaction_revision+1
  from public.bf_discoveries discovery
  where discovery.identity=new.identity
    and discovery.kind='fusion'
    and feed.discovery_id=discovery.id
    and feed.discovered_at>=day_start
    and feed.discovered_at<day_start+interval '1 day';
  return new;
end;
$$;
revoke all on function public.bf_daily_fusion_feed_art_revision() from public,anon,authenticated;

drop trigger if exists bf_daily_fusion_feed_art_revision on public.bf_shared_defaults;
create trigger bf_daily_fusion_feed_art_revision
after insert or update of image_path on public.bf_shared_defaults
for each row execute function public.bf_daily_fusion_feed_art_revision();

notify pgrst,'reload schema';
commit;
