begin;

alter table public.bf_mini_rooms
  add column if not exists rematch_partner_id uuid
    references auth.users(id) on delete set null;

create index if not exists bf_mini_public_team_rematch
  on public.bf_mini_rooms(host_id, rematch_partner_id, created_at desc)
  where kind = 'public' and game = 'youknow' and mode = 'teams'
    and status = 'waiting' and rematch_partner_id is not null;

create or replace function public.bf_mini_public_match(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  game_value text;
  mode_value text;
  capacity_value integer;
  partner_text text;
  partner_id uuid;
  partner_team integer;
  current_room public.bf_mini_rooms;
  match_room public.bf_mini_rooms;
  joined_room_id uuid;
  join_payload jsonb;
begin
  if uid is null then raise exception 'Sign in to play'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'Choose a valid public minigame';
  end if;

  game_value := p_payload->>'game';
  mode_value := coalesce(p_payload->>'mode', 'solo');
  if coalesce(p_payload->>'capacity', '2') !~ '^(2|4)$' then
    raise exception 'Choose a valid public room size';
  end if;
  capacity_value := coalesce(p_payload->>'capacity', '2')::integer;

  if game_value is null or game_value not in ('youknow', 'blackjack', 'connect_four', 'chess', 'checkers')
    or mode_value not in ('solo', 'teams')
    or (game_value = 'youknow' and mode_value = 'teams' and capacity_value <> 4)
    or (game_value <> 'youknow' and mode_value <> 'solo')
    or (game_value in ('connect_four', 'chess', 'checkers') and capacity_value <> 2) then
    raise exception 'These public room settings are not supported';
  end if;

  partner_text := p_payload->>'rematch_teammate_id';
  if partner_text is not null then
    if game_value <> 'youknow' or mode_value <> 'teams'
      or partner_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Choose a valid YouKnow teammate rematch';
    end if;
    partner_id := partner_text::uuid;
    if partner_id = uid or not exists(select 1 from auth.users where id = partner_id) then
      raise exception 'Choose a valid YouKnow teammate rematch';
    end if;
  end if;

  -- Serialize compatible searches before taking the account lock. This keeps
  -- simultaneous Public Room selections from opening separate empty rooms.
  perform pg_advisory_xact_lock(hashtextextended(
    'bf-mini-public:' || game_value || ':' || mode_value || ':' || capacity_value::text, 0
  ));
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 120));

  select r.* into current_room
  from public.bf_mini_rooms r
  join public.bf_mini_seats s on s.room_id = r.id
  where s.user_id = uid and not s.forfeited
    and r.status in ('waiting', 'preparing', 'active')
    and r.expires_at > clock_timestamp()
  order by r.created_at desc
  limit 1
  for update of r;

  if current_room.id is not null then
    if current_room.game = game_value
      and current_room.mode = mode_value
      and current_room.capacity = capacity_value
      and current_room.kind = 'public'
      and current_room.status = 'waiting'
      and (current_room.fill_at is null or current_room.fill_at > clock_timestamp()) then
      if partner_id is not null and current_room.host_id = uid
        and current_room.rematch_partner_id is null then
        update public.bf_mini_rooms
        set rematch_partner_id = partner_id
        where id = current_room.id and host_id = uid and rematch_partner_id is null;
      end if;
      return current_room.id;
    end if;
    raise exception 'Leave or finish your current minigame first';
  end if;

  -- A returning teammate gets first access to the public room opened by their
  -- partner. Generic public searches can still join that room while it waits.
  if partner_id is not null then
    select r.* into match_room
    from public.bf_mini_rooms r
    where r.kind = 'public'
      and r.game = 'youknow'
      and r.mode = 'teams'
      and r.capacity = 4
      and r.status = 'waiting'
      and r.host_id = partner_id
      and r.rematch_partner_id = uid
      and r.expires_at > clock_timestamp()
      and (r.fill_at is null or r.fill_at > clock_timestamp())
      and (select count(*) from public.bf_mini_seats s where s.room_id = r.id) < r.capacity
    order by r.created_at desc, r.id
    limit 1
    for update of r;

    if match_room.id is not null then
      join_payload := jsonb_set(p_payload, '{room_id}', to_jsonb(match_room.id), true);
      joined_room_id := public.bf_mini_lobby('join_public', join_payload);

      select s.seat % 2 into partner_team
      from public.bf_mini_seats s
      where s.room_id = joined_room_id and s.user_id = partner_id
        and not s.is_bot and not s.forfeited;

      -- Use the normal team-selection rules. If that team is already full
      -- with ready players, keep the new player in their assigned open seat.
      if partner_team is not null and exists (
        select 1
        from generate_series(0, 3) slots(seat)
        left join public.bf_mini_seats occupied
          on occupied.room_id = joined_room_id and occupied.seat = slots.seat
        where slots.seat % 2 = partner_team
          and (occupied.seat is null or occupied.is_bot
            or (occupied.user_id is not null and not occupied.ready and not occupied.forfeited))
      ) then
        perform public.bf_mini_choose_team(joined_room_id, partner_team);
      end if;
      return joined_room_id;
    end if;

    -- Keep the rematch open to everyone instead of consuming a different
    -- public room before the expected teammate has a chance to return.
    joined_room_id := public.bf_mini_lobby('create_public', p_payload);
    update public.bf_mini_rooms
    set rematch_partner_id = partner_id
    where id = joined_room_id and host_id = uid and kind = 'public'
      and game = 'youknow' and mode = 'teams' and status = 'waiting';
    if not found then raise exception 'Could not save the public teammate rematch'; end if;
    return joined_room_id;
  end if;

  select r.* into match_room
  from public.bf_mini_rooms r
  where r.kind = 'public'
    and r.game = game_value
    and r.mode = mode_value
    and r.capacity = capacity_value
    and r.status = 'waiting'
    and r.expires_at > clock_timestamp()
    and (r.fill_at is null or r.fill_at > clock_timestamp())
    and (select count(*) from public.bf_mini_seats s where s.room_id = r.id) < r.capacity
  order by r.created_at, r.id
  limit 1
  for update of r;

  if match_room.id is null then
    return public.bf_mini_lobby('create_public', p_payload);
  end if;

  join_payload := jsonb_set(p_payload, '{room_id}', to_jsonb(match_room.id), true);
  return public.bf_mini_lobby('join_public', join_payload);
end;
$function$;

revoke all on function public.bf_mini_public_match(jsonb) from public, anon;
grant execute on function public.bf_mini_public_match(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
