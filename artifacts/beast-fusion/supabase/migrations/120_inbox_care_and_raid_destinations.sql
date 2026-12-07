begin;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;

alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check
  check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
  );

-- Repair notifications already delivered with the obsolete Care Den route.
update public.bf_inbox_messages
set action_path = '/minigames/care'
where action_path = '/care'
  and request_payload->>'care_level_ready' = 'true';

-- Make older Room Raid injury and victory notices open their originating room.
update public.bf_inbox_messages
set action_path = '/raids?room=' || (request_payload->>'room_id')
where request_payload ? 'room_raid_injury'
  and request_payload->>'room_id' is not null;

update public.bf_inbox_messages
set action_path = '/raids?room=' || (request_payload->>'room_raid_victory')
where request_payload ? 'room_raid_victory'
  and request_payload->>'room_raid_victory' is not null;

do $migration$
declare
  definition text;
  old_fragment text;
begin
  definition := pg_get_functiondef('public.bf_care_send_level_notice(uuid,uuid,integer)'::regprocedure);
  old_fragment := $old$jsonb_build_object('care_level_ready',true,'card_id',p_card,'level',p_level),'/care')$old$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not find the Care Den Inbox destination';
  end if;
  definition := replace(
    definition,
    old_fragment,
    $new$jsonb_build_object('care_level_ready',true,'card_id',p_card,'level',p_level),'/minigames/care')$new$
  );
  execute definition;

  definition := pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure);
  old_fragment := 'insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload)';
  if length(definition) - length(replace(definition, old_fragment, '')) <> length(old_fragment) * 2 then
    raise exception 'Expected exactly two Room Raid Inbox message inserts';
  end if;
  definition := replace(
    definition,
    old_fragment,
    'insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)'
  );

  old_fragment := $old$jsonb_build_object('room_raid_injury',inj_id,'room_id',r.id))$old$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not find the Room Raid injury notification payload';
  end if;
  definition := replace(
    definition,
    old_fragment,
    $new$jsonb_build_object('room_raid_injury',inj_id,'room_id',r.id),'/raids?room='||r.id)$new$
  );

  old_fragment := $old$jsonb_build_object('room_raid_victory',r.id))$old$;
  if position(old_fragment in definition) = 0 then
    raise exception 'Could not find the Room Raid victory notification payload';
  end if;
  definition := replace(
    definition,
    old_fragment,
    $new$jsonb_build_object('room_raid_victory',r.id),'/raids?room='||r.id)$new$
  );
  execute definition;
end
$migration$;

notify pgrst, 'reload schema';
commit;
