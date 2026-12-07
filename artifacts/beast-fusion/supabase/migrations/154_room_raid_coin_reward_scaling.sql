begin;

alter table public.bf_room_raids
  add column if not exists base_coin_reward bigint;

-- Existing rooms have not had their coin rewards scaled yet, so their current
-- reward snapshot is the original per-contributor amount.
update public.bf_room_raids
set base_coin_reward = greatest(0, coalesce((raid #>> '{rewards,coins}')::bigint, 0))
where base_coin_reward is null;

alter table public.bf_room_raids
  alter column base_coin_reward set default 0,
  alter column base_coin_reward set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.bf_room_raids'::regclass
      and conname = 'bf_room_raids_base_coin_reward_nonnegative'
  ) then
    alter table public.bf_room_raids
      add constraint bf_room_raids_base_coin_reward_nonnegative check (base_coin_reward >= 0);
  end if;
end $$;

create or replace function public.bf_room_raid_coins_for_members(
  p_base_coins bigint,
  p_previous_members bigint
) returns bigint
language sql immutable
set search_path = public, pg_temp
as $$
  select least(
    2147483647::numeric,
    round(greatest(coalesce(p_base_coins, 0), 0)::numeric
      * (2 + greatest(coalesce(p_previous_members, 0), 0)::numeric) / 2)
  )::bigint
$$;

revoke all on function public.bf_room_raid_coins_for_members(bigint, bigint) from public, anon, authenticated;

create or replace function public.bf_room_raid_scale_coins_with_hp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous_members bigint;
begin
  if tg_op = 'INSERT' then
    new.base_coin_reward := greatest(
      0,
      coalesce((new.raid #>> '{rewards,coins}')::bigint, 0)
    );
    return new;
  end if;

  if new.max_hp <= old.max_hp then
    return new;
  end if;

  select count(*) into previous_members
  from public.bf_room_raid_members
  where room_id = old.id;

  new.base_coin_reward := old.base_coin_reward;
  new.raid := jsonb_set(
    new.raid,
    '{rewards,coins}',
    to_jsonb(public.bf_room_raid_coins_for_members(old.base_coin_reward, previous_members)),
    true
  );
  return new;
end
$$;

revoke all on function public.bf_room_raid_scale_coins_with_hp() from public, anon, authenticated;

drop trigger if exists bf_room_raid_capture_base_coin_reward on public.bf_room_raids;
create trigger bf_room_raid_capture_base_coin_reward
before insert on public.bf_room_raids
for each row execute function public.bf_room_raid_scale_coins_with_hp();

drop trigger if exists bf_room_raid_scale_coin_reward_with_hp on public.bf_room_raids;
create trigger bf_room_raid_scale_coin_reward_with_hp
before update of max_hp on public.bf_room_raids
for each row execute function public.bf_room_raid_scale_coins_with_hp();

commit;
