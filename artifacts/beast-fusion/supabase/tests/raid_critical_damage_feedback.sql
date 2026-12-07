begin;

do $test$
declare
  room_advance text;
  room_state text;
  solo_tap text;
  solo_advance text;
  solo_state text;
begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='bf_room_raid_ticks' and column_name='critical_hits')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='bf_solo_raid_ticks' and column_name='critical_hits') then
    raise exception 'Both raid tick ledgers must record critical hits';
  end if;

  room_advance:=pg_get_functiondef('public.bf_room_raid_advance()'::regprocedure);
  if position('critical_roll:=random()' in room_advance)=0
     or position('critical_hits:=critical_hits+1' in room_advance)=0
     or position('damage,critical_hits' in room_advance)=0 then
    raise exception 'Room Raid hourly strikes must record server-rolled criticals';
  end if;
  room_state:=pg_get_functiondef('public.bf_room_raid_state(uuid)'::regprocedure);
  if position('latest_critical' in room_state)=0 or position('critical_hits' in room_state)=0 then
    raise exception 'Room Raid state must expose a latest critical event';
  end if;

  solo_tap:=pg_get_functiondef('public.bf_solo_raid_manual_tap(jsonb)'::regprocedure);
  if position('critical_roll:=random()' in solo_tap)=0
     or position('critical_hits' in solo_tap)=0
     or position('''critical_hits'',critical_hits' in solo_tap)=0 then
    raise exception 'Solo Raid taps must return server-rolled critical counts';
  end if;
  solo_advance:=pg_get_functiondef('public.bf_solo_raid_advance(uuid)'::regprocedure);
  if position('critical_roll:=random()' in solo_advance)=0
     or position('critical_hits:=critical_hits+1' in solo_advance)=0
     or position('damage,critical_hits' in solo_advance)=0 then
    raise exception 'Solo Raid hourly strikes must record server-rolled criticals';
  end if;
  solo_state:=pg_get_functiondef('public.bf_solo_raid_state()'::regprocedure);
  if position('latest_critical' in solo_state)=0 then
    raise exception 'Solo Raid state must expose a latest critical event';
  end if;
end
$test$;

rollback;
