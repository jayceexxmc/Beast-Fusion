begin;

drop index if exists public.bf_trophy_wars_coop_guest_match_idx;
create unique index bf_trophy_wars_coop_guest_match_idx
  on public.bf_trophy_wars_coop_lobbies(guest_user_id)
  where status='starting' and guest_user_id is not null;

do $$
declare
  definition text;
begin
  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_response(uuid)'::regprocedure);
  definition:=replace(definition,
    'if uid not in (lobby.host_user_id,lobby.invited_user_id,lobby.guest_user_id) then',
    'if uid is distinct from lobby.host_user_id and uid is distinct from lobby.invited_user_id and uid is distinct from lobby.guest_user_id then');
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_start(uuid)'::regprocedure);
  definition:=replace(definition,
    'if uid not in (lobby.host_user_id,lobby.guest_user_id) then',
    'if uid is distinct from lobby.host_user_id and uid is distinct from lobby.guest_user_id then');
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_cancel(uuid)'::regprocedure);
  definition:=replace(definition,
    'if lobby.id is null or lobby.host_user_id<>uid or lobby.status<>''waiting'' then',
    'if uid is null or lobby.id is null or lobby.host_user_id is distinct from uid or lobby.status<>''waiting'' then');
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_lobby_create(uuid,text,jsonb)'::regprocedure);
  definition:=replace(definition,
    'if p_request_id is null or p_mode not in (''matchmaking'',''friend'',''bot'') then',
    'if p_request_id is null or coalesce(p_mode,'''') not in (''matchmaking'',''friend'',''bot'') then');
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_validate_roster(uuid,jsonb)'::regprocedure);
  definition:=replace(definition,
    'if p_user_id is null or jsonb_typeof(p_roster)<>''array'' or jsonb_array_length(p_roster)<>3 then',
    'if p_user_id is null or coalesce(jsonb_typeof(p_roster),'''')<>''array'' then raise exception ''Choose exactly three trophies for your co-op team''; end if; if jsonb_array_length(p_roster)<>3 then');
  execute definition;
end
$$;

notify pgrst,'reload schema';
commit;
