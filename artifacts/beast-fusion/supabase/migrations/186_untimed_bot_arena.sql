begin;
set local lock_timeout='5s';

-- A disconnected human is still a human opponent. Never disable a real
-- multiplayer match's clock merely because another player's seat is bot-controlled.
create or replace function public.bf_arena_turns_are_timed(p_room uuid)
returns boolean language sql stable security definer
set search_path=public,pg_temp
as $$
 select count(*)>1 from public.bf_seats where room_id=p_room and not is_bot;
$$;
revoke all on function public.bf_arena_turns_are_timed(uuid) from public,anon,authenticated;

-- Patch the current implementations, preserving later scoring, deck, reward,
-- reconnect and ranked wrappers. Each anchor must match exactly once.
do $patch$
declare routine text;anchor text;replacement text;definition text;
begin
 for routine,anchor,replacement in
  select * from (values
   ('public.bf_start(uuid)',
    'clock_timestamp()+make_interval(secs=>r.turn_seconds)',
    'case when public.bf_arena_turns_are_timed(r.id) then clock_timestamp()+make_interval(secs=>r.turn_seconds) else ''infinity''::timestamptz end'),
   ('public.bf_online_action_core(text,jsonb)',
    'if clock_timestamp()>=m.deadline then',
    'if public.bf_arena_turns_are_timed(rid) and clock_timestamp()>=m.deadline then'),
   ('public.bf_online_state(uuid)',
    'else to_jsonb(m) end',
    'else to_jsonb(m)||jsonb_build_object(''turn_timed'',public.bf_arena_turns_are_timed(rid)) end'),
   ('public.bf_worker_tick_before_ranked()',
    'processed integer:=0;',
    'processed integer:=0; turn_timed boolean;'),
   ('public.bf_worker_tick_before_ranked()',
    'if m.id is null or m.state=''completed'' then continue; end if;',
    'if m.id is null or m.state=''completed'' then continue; end if;'||chr(10)||
    '    turn_timed:=public.bf_arena_turns_are_timed(r.id);'),
   ('public.bf_worker_tick_before_ranked()',
    'where room_id=r.id and not is_bot and not bot_controlled'||chr(10),
    'where room_id=r.id and not is_bot and not bot_controlled and turn_timed'||chr(10)),
   ('public.bf_worker_tick_before_ranked()',
    'deadline=clock_timestamp()+make_interval(secs=>r.turn_seconds)',
    'deadline=case when turn_timed then clock_timestamp()+make_interval(secs=>r.turn_seconds) else ''infinity''::timestamptz end'),
   ('public.bf_worker_tick_before_ranked()',
    'elsif m.deadline<=clock_timestamp() then',
    'elsif turn_timed and m.deadline<=clock_timestamp() then'),
   ('public.bf_solo_tick()',
    '(status=''active'' and last_action_at<=clock_timestamp()-interval ''90 seconds'')'||chr(10)||
    '  or (status=''completed'' and outcome is null)',
    '(status=''completed'' and outcome is null) -- Thinking time is unlimited.')
  ) as patches(routine,anchor,replacement)
 loop
  definition:=pg_get_functiondef(routine::regprocedure);
  if position(replacement in definition)>0 then continue;end if;
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
   raise exception 'Inspect the current Arena definition for % before applying this patch',routine;
  end if;
  execute replace(definition,anchor,replacement);
 end loop;
end $patch$;

-- Preserve already-started bot-only games, including seats taken over under
-- the previous reconnect timeout. Intentional forfeits must remain forfeited.
update public.bf_matches m set deadline='infinity'::timestamptz,version=m.version+1
from public.bf_rooms r
where m.room_id=r.id and r.status='active' and m.state<>'completed'
 and not public.bf_arena_turns_are_timed(r.id) and m.deadline<>'infinity'::timestamptz;
update public.bf_seats s set bot_controlled=false
from public.bf_rooms r
where s.room_id=r.id and r.status='active' and not s.is_bot
 and s.bot_controlled and s.forfeited_at is null
 and not public.bf_arena_turns_are_timed(r.id);
commit;
