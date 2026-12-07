begin;

create table if not exists public.bf_room_raid_boss_participation (
  user_id uuid not null references auth.users(id) on delete cascade,
  template_id uuid not null references public.bf_room_raid_catalog(id),
  first_room_id uuid not null references public.bf_room_raids(id),
  joined_at timestamptz not null,
  primary key (user_id, template_id)
);

-- Preserve participation history for every existing room, including resigned
-- members and defeated/abandoned rooms. Keep the player's first attempt.
insert into public.bf_room_raid_boss_participation(user_id, template_id, first_room_id, joined_at)
select distinct on (m.user_id, r.template_id)
  m.user_id, r.template_id, r.id, m.joined_at
from public.bf_room_raid_members m
join public.bf_room_raids r on r.id = m.room_id
order by m.user_id, r.template_id, m.joined_at, r.id
on conflict (user_id, template_id) do nothing;

alter table public.bf_room_raid_boss_participation enable row level security;
revoke all on public.bf_room_raid_boss_participation from public, anon, authenticated;

create or replace function public.bf_room_raid_record_boss_participation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  boss_template uuid;
begin
  if tg_op = 'UPDATE' then
    if new.room_id is distinct from old.room_id
      or new.user_id is distinct from old.user_id then
      raise exception 'Raid membership identity cannot be changed';
    end if;
    if old.status = 'resigned' and new.status = 'active' then
      raise exception 'You can join each raid boss only once; resigning does not reset eligibility';
    end if;
    return new;
  end if;

  select template_id into boss_template
  from public.bf_room_raids
  where id = new.room_id;

  if boss_template is null then
    raise exception 'Raid room unavailable';
  end if;

  insert into public.bf_room_raid_boss_participation(user_id, template_id, first_room_id, joined_at)
  values (new.user_id, boss_template, new.room_id, new.joined_at)
  on conflict (user_id, template_id) do nothing;

  if not found then
    raise exception 'You have already joined a raid for this boss. Each player can join a boss only once.';
  end if;

  return new;
end
$$;

revoke all on function public.bf_room_raid_record_boss_participation() from public, anon, authenticated;

drop trigger if exists bf_room_raid_record_boss_participation_insert on public.bf_room_raid_members;
create trigger bf_room_raid_record_boss_participation_insert
before insert on public.bf_room_raid_members
for each row execute function public.bf_room_raid_record_boss_participation();

drop trigger if exists bf_room_raid_record_boss_participation_update on public.bf_room_raid_members;
create trigger bf_room_raid_record_boss_participation_update
before update of room_id, user_id, status on public.bf_room_raid_members
for each row execute function public.bf_room_raid_record_boss_participation();

commit;
