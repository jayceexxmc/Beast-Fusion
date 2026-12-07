begin;
do $test$
declare
  u uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  rid uuid;
  joined uuid;
  switch_id uuid;
  i integer;
begin
  for i in 1..5 loop
    insert into auth.users(id,email,raw_user_meta_data)
    values (u[i],u[i]||'@youknow-team.test',jsonb_build_object('username','TeamQA'||i));
  end loop;

  -- Private-room members can move to a vacant team seat before readying up.
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  rid := public.bf_mini_lobby('create','{"game":"youknow","mode":"teams","capacity":4}');
  perform public.bf_mini_choose_team(rid,1);
  assert (select seat=1 from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  assert not (select ready from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  delete from public.bf_mini_rooms where id=rid;

  -- A full public room requires approval from the player whose seat will move.
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  rid := public.bf_mini_lobby('create_public','{"game":"youknow","mode":"teams","capacity":4}');
  for i in 2..4 loop
    perform set_config('request.jwt.claim.sub',u[i]::text,true);
    joined := public.bf_mini_lobby('join_public',jsonb_build_object('room_id',rid));
    assert joined=rid;
  end loop;
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
  perform public.bf_mini_choose_team(rid,1);
  assert (select seat=0 from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  assert (select seat=1 from public.bf_mini_seats where room_id=rid and user_id=u[2]);
  assert (select ready from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  select id into switch_id from public.bf_mini_team_switch_requests
    where room_id=rid and requester_id=u[1] and status='pending';
  assert switch_id is not null;
  assert public.bf_mini_load(rid,u[1],null)->'team_switch_request'->>'id'=switch_id::text;
  assert public.bf_mini_load(rid,u[3],null)->'team_switch_request'->>'id'=switch_id::text;

  perform set_config('request.jwt.claim.sub',u[3]::text,true);
  begin
    perform public.bf_mini_team_switch_action(rid,switch_id,'approve');
    raise exception 'A non-displaced player approved a team switch';
  exception when others then
    if sqlerrm = 'A non-displaced player approved a team switch' then raise; end if;
    if sqlerrm not like 'Only the displaced player%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub',u[2]::text,true);
  perform public.bf_mini_team_switch_action(rid,switch_id,'approve');
  assert (select seat=1 and not ready from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  assert (select seat=0 and not ready from public.bf_mini_seats where room_id=rid and user_id=u[2]);

  -- A declined request does not move either player.
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  perform public.bf_mini_choose_team(rid,0);
  select id into switch_id from public.bf_mini_team_switch_requests
    where room_id=rid and requester_id=u[1] and status='pending';
  assert switch_id is not null;
  perform set_config('request.jwt.claim.sub',u[2]::text,true);
  perform public.bf_mini_team_switch_action(rid,switch_id,'decline');
  assert (select seat=1 from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  assert (select seat=0 from public.bf_mini_seats where room_id=rid and user_id=u[2]);

  -- A pending consent request prevents the host from starting the table.
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  perform public.bf_mini_choose_team(rid,0);
  for i in 1..4 loop
    perform set_config('request.jwt.claim.sub',u[i]::text,true);
    perform public.bf_mini_lobby('ready',jsonb_build_object('room_id',rid));
  end loop;
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  begin
    perform public.bf_mini_lobby('start',jsonb_build_object('room_id',rid));
    raise exception 'The lobby started with a pending team-switch request';
  exception when others then
    if sqlerrm = 'The lobby started with a pending team-switch request' then raise; end if;
    if sqlerrm not like 'Resolve the pending team-switch request%' then raise; end if;
  end;
  delete from public.bf_mini_rooms where id=rid;

  -- Private team rooms allow immediate movement into an open teammate seat.
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  rid := public.bf_mini_lobby('create','{"game":"youknow","mode":"teams","capacity":4}');
  perform public.bf_mini_choose_team(rid,1);
  assert (select seat=1 from public.bf_mini_seats where room_id=rid and user_id=u[1]);
  delete from public.bf_mini_rooms where id=rid;

  -- An invited friend is seated alongside the inviter when that team has room.
  perform set_config('request.jwt.claim.sub',u[1]::text,true);
  rid := public.bf_mini_lobby('create','{"game":"youknow","mode":"teams","capacity":4}');
  insert into public.bf_inbox_messages(
    sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload
  ) values (
    u[1],'TeamQA1',gen_random_uuid(),'player',u[5],'Room invitation','Join the room.','[]',
    jsonb_build_object('friend_room_invite','true','room_type','minigame','room_id',rid)
  );
  perform set_config('request.jwt.claim.sub',u[5]::text,true);
  joined := public.bf_mini_lobby('join',jsonb_build_object('token',(select invite_token from public.bf_mini_rooms where id=rid)));
  assert joined=rid;
  assert (select seat%2=0 from public.bf_mini_seats where room_id=rid and user_id=u[5]);
  delete from public.bf_mini_rooms where id=rid;
end
$test$;
rollback;
