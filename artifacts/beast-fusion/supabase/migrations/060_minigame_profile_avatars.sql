begin;
-- Preserve the current loader, membership check, reconnect behavior and XP receipts.
create or replace function public.bf_mini_load(p_room uuid,p_uid uuid default null,p_request uuid default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_mini_rooms; seats jsonb;
begin
 select * into r from public.bf_mini_rooms where id=p_room;
 if r.id is null then raise exception 'Room not found'; end if;
 if p_uid is not null and not exists(select 1 from public.bf_mini_seats where room_id=p_room and user_id=p_uid) then
  raise exception 'Room membership required'; end if;
 if p_uid is not null then
  update public.bf_mini_seats set last_seen_at=clock_timestamp(),control_bot=false where room_id=p_room and user_id=p_uid and not forfeited;
 end if;
 select coalesce(jsonb_agg(to_jsonb(s)||jsonb_build_object(
  'level',(select p.level from public.profiles p where p.id=s.user_id),
  'avatar_path',(select case when not s.is_bot and p.avatar_url ~*
    ('^'||s.user_id::text||'/avatars/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp)$')
    then p.avatar_url else null end from public.profiles p where p.id=s.user_id),
  'team',case when r.mode='teams' then s.seat%2 else null end) order by seat),'[]')
 into seats from public.bf_mini_seats s where room_id=p_room;
 return jsonb_build_object('room',to_jsonb(r),'seats',seats,
  'xp_rewards',(select coalesce(jsonb_agg(jsonb_build_object('seat',seat,'xp',xp,
   'level_before',level_before,'level_after',level_after)),'[]'::jsonb)
   from public.bf_mini_xp_rewards where room_id=p_room),'already_applied',
  exists(select 1 from public.bf_mini_receipts where room_id=p_room and user_id=p_uid and request_id=p_request));
end $$;
revoke all on function public.bf_mini_load(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_mini_load(uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
