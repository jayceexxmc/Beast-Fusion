begin;

do $$
declare
  definition text;
begin
  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_response(uuid)'::regprocedure);
  if position('''match_id'',lobby.match_id' in definition)=0 then
    raise exception 'Expected co-op lobby response shape was not found';
  end if;
  definition:=replace(definition,
    '''guest_name'',guest_name,''expires_at'',lobby.expires_at,''match_id'',lobby.match_id',
    '''guest_name'',guest_name,''expires_at'',lobby.expires_at,''match_id'',lobby.match_id,''my_roster'',case when uid=lobby.host_user_id then lobby.host_roster when uid=lobby.guest_user_id then lobby.guest_roster else ''[]''::jsonb end');
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_current()'::regprocedure);
  definition:=replace(definition,
    'and (host_user_id=uid or invited_user_id=uid)',
    'and host_user_id=uid');
  execute definition;
end
$$;

notify pgrst,'reload schema';
commit;
