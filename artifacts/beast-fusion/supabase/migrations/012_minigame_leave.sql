begin;
alter table public.bf_mini_seats add column forfeited boolean not null default false;
-- Patch the installed definitions with explicit guards rather than changing
-- transient disconnect takeover, which must retain human reward eligibility.
do $$
declare definition text;old text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
 old:='where occupied.user_id=uid and (live.status';
 replacement:='where occupied.user_id=uid and not occupied.forfeited and (live.status';
 if position(old in definition)=0 then raise exception 'Unexpected minigame lobby definition'; end if;
 definition:=replace(definition,old,replacement);
 definition:=replace(definition,'set control_bot=true,last_seen_at=','set control_bot=true,forfeited=true,last_seen_at=');
 execute definition;
 definition:=pg_get_functiondef('public.bf_mini_load(uuid,uuid,uuid)'::regprocedure);
 definition:=replace(definition,'where room_id=p_room and user_id=p_uid;',
  'where room_id=p_room and user_id=p_uid and not forfeited;');
 execute definition;
 definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
 old:='and not is_bot and user_id is not null order by user_id';
 if position(old in definition)=0 then raise exception 'Unexpected minigame commit definition'; end if;
 definition:=replace(definition,old,'and not is_bot and not forfeited and user_id is not null order by user_id');
 execute definition;
end $$;
commit;
