begin;
set local lock_timeout='5s';

-- Capture XP from the room's own snapshot, never from an edited catalog boss.
alter table public.bf_room_raids
 add column base_account_xp_reward bigint,
 add column base_pet_xp_reward bigint;
update public.bf_room_raids set
 base_account_xp_reward=greatest(0,coalesce((raid#>>'{rewards,account_xp}')::bigint,0)),
 base_pet_xp_reward=greatest(0,coalesce((raid#>>'{rewards,pet_xp}')::bigint,0));
alter table public.bf_room_raids
 alter column base_account_xp_reward set default 0,
 alter column base_account_xp_reward set not null,
 alter column base_pet_xp_reward set default 0,
 alter column base_pet_xp_reward set not null,
 add constraint bf_room_raids_base_account_xp_nonnegative check(base_account_xp_reward>=0),
 add constraint bf_room_raids_base_pet_xp_nonnegative check(base_pet_xp_reward>=0);

-- Both existing room triggers already use this function. Keep coin behavior,
-- linear HP, member locking and join retry behavior unchanged.
create or replace function public.bf_room_raid_scale_coins_with_hp()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare previous_members bigint;
begin
 if tg_op='INSERT' then
  new.base_coin_reward:=greatest(0,coalesce((new.raid#>>'{rewards,coins}')::bigint,0));
  new.base_account_xp_reward:=greatest(0,coalesce((new.raid#>>'{rewards,account_xp}')::bigint,0));
  new.base_pet_xp_reward:=greatest(0,coalesce((new.raid#>>'{rewards,pet_xp}')::bigint,0));
  return new;
 end if;
 if new.max_hp<=old.max_hp then return new;end if;
 select count(*) into previous_members from public.bf_room_raid_members where room_id=old.id;
 new.base_coin_reward:=old.base_coin_reward;
 new.base_account_xp_reward:=old.base_account_xp_reward;
 new.base_pet_xp_reward:=old.base_pet_xp_reward;
 new.raid:=jsonb_set(new.raid,'{rewards,coins}',
  to_jsonb(public.bf_room_raid_coins_for_members(old.base_coin_reward,previous_members)),true);
 if new.visibility='public' and not new.summoned and old.status='active' and new.status='active' then
  new.raid:=jsonb_set(jsonb_set(new.raid,'{rewards,account_xp}',
   to_jsonb(public.bf_room_raid_coins_for_members(old.base_account_xp_reward,previous_members)),true),
   '{rewards,pet_xp}',to_jsonb(public.bf_room_raid_coins_for_members(old.base_pet_xp_reward,previous_members)),true);
 end if;
 return new;
end $$;
revoke all on function public.bf_room_raid_scale_coins_with_hp() from public,anon,authenticated;

-- Bring currently active public rooms into line with their existing distinct
-- membership. Finished/abandoned rooms and claimed receipts are never rewritten.
update public.bf_room_raids r set raid=jsonb_set(jsonb_set(r.raid,'{rewards,account_xp}',
 to_jsonb(public.bf_room_raid_coins_for_members(r.base_account_xp_reward,
  greatest((select count(*) from public.bf_room_raid_members m where m.room_id=r.id)-1,0))),true),
 '{rewards,pet_xp}',to_jsonb(public.bf_room_raid_coins_for_members(r.base_pet_xp_reward,
  greatest((select count(*) from public.bf_room_raid_members m where m.room_id=r.id)-1,0))),true)
where r.status='active' and r.visibility='public' and not r.summoned;
notify pgrst,'reload schema';
commit;
