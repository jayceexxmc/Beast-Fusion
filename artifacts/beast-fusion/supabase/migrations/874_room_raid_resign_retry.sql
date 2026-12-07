begin;
select set_config('search_path', 'public, pg_temp', true);

create or replace function public.bf_room_raid_record_boss_participation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  boss_template uuid;
  prior_participation public.bf_room_raid_boss_participation;
begin
  if tg_op = 'UPDATE' then
    if new.room_id is distinct from old.room_id
      or new.user_id is distinct from old.user_id
    then
      raise exception 'Raid membership identity cannot be changed';
    end if;
    if old.status = 'resigned' and new.status = 'active' then
      raise exception 'You cannot rejoin this room after resigning; start a new room instead';
    end if;
    return new;
  end if;

  select template_id into boss_template
  from public.bf_room_raids
  where id = new.room_id;

  if boss_template is null then
    raise exception 'Raid room unavailable';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('room-raid-boss:' || new.user_id::text || ':' || boss_template::text, 0)
  );

  select * into prior_participation
  from public.bf_room_raid_boss_participation
  where user_id = new.user_id and template_id = boss_template
  for update;

  if found then
    if not exists (
      select 1
      from public.bf_room_raid_members prior_member
      where prior_member.room_id = prior_participation.first_room_id
        and prior_member.user_id = new.user_id
        and prior_member.status = 'resigned'
    ) then
      raise exception 'You already have an active or completed attempt for this raid boss';
    end if;

    -- Track the latest attempt so another retry is allowed only after it too
    -- has been resigned, not while the player is still fighting.
    update public.bf_room_raid_boss_participation
    set first_room_id = new.room_id,
        joined_at = new.joined_at
    where user_id = new.user_id and template_id = boss_template;
  else
    insert into public.bf_room_raid_boss_participation(user_id, template_id, first_room_id, joined_at)
    values (new.user_id, boss_template, new.room_id, new.joined_at);
  end if;

  return new;
end
$function$;

revoke all on function public.bf_room_raid_record_boss_participation()
  from public, anon, authenticated;

commit;
