begin;

-- Give each Jungle Temple north base its own route around the shared center.
do $$
begin
  if not exists (
    select 1 from public.bf_trophy_wars_map_layouts where map_id='jungle'
  ) then
    raise exception 'Jungle Temple map layout is missing';
  end if;
end
$$;

update public.bf_trophy_wars_map_layouts
set edge_indices =
  edge_indices
  || case when edge_indices @> '[[0,2]]'::jsonb then '[]'::jsonb else '[[0,2]]'::jsonb end
  || case when edge_indices @> '[[1,3]]'::jsonb then '[]'::jsonb else '[[1,3]]'::jsonb end
where map_id='jungle';

-- Existing games save their graph, so update active Jungle matches too.
update public.bf_trophy_wars_matches
set state=jsonb_set(
      state,
      '{edges}',
      public.bf_trophy_wars_map_art('jungle')->'edges',
      true
    ),
    updated_at=clock_timestamp()
where status='active'
  and state->>'map_id'='jungle'
  and state->'edges' is distinct from public.bf_trophy_wars_map_art('jungle')->'edges';

create or replace function public.bf_trophy_wars_user_has_active_match(p_user_id uuid)
returns boolean
language sql stable security definer set search_path=public,pg_temp
as $$
  select exists(
    select 1
    from public.bf_trophy_wars_matches match_row
    where match_row.status='active'
      and (match_row.user_id=p_user_id or match_row.co_op_user_id=p_user_id)
      and match_row.co_op_left_user_id is distinct from p_user_id
  )
$$;

revoke all on function public.bf_trophy_wars_user_has_active_match(uuid) from public,anon,authenticated;

-- A player who left may start another match while their former teammate finishes.
drop index if exists public.bf_trophy_wars_one_active_match;
create unique index bf_trophy_wars_one_active_match
  on public.bf_trophy_wars_matches(user_id)
  where status='active' and co_op_left_user_id is distinct from user_id;

drop index if exists public.bf_trophy_wars_one_active_coop_match;
create unique index bf_trophy_wars_one_active_coop_match
  on public.bf_trophy_wars_matches(co_op_user_id)
  where status='active' and co_op_user_id is not null
    and co_op_left_user_id is distinct from co_op_user_id;

-- Keep the rewrite helper temporary; these guarded replacements preserve the
-- rest of the currently deployed routines and fail closed if a source changed.
create or replace function pg_temp.patch_trophy_wars_definition(
  p_signature regprocedure,p_old text,p_new text
)
returns void language plpgsql as $$
declare
  definition text:=pg_get_functiondef(p_signature);
  occurrences integer;
begin
  if position(p_old in definition)=0 then
    if position(p_new in definition)>0 then return; end if;
    raise exception 'Could not find expected source in %',p_signature;
  end if;
  occurrences:=(length(definition)-length(replace(definition,p_old,'')))/length(p_old);
  if occurrences<>1 then
    raise exception 'Expected one source match in %, found %',p_signature,occurrences;
  end if;
  execute replace(definition,p_old,p_new);
end
$$;

select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_state()'::regprocedure,
  'where user_id=uid or co_op_user_id=uid order by created_at desc limit 1;',
  'where (user_id=uid or co_op_user_id=uid)'||chr(10)||
  '      and not (status=''active'' and co_op_left_user_id=uid)'||chr(10)||
  '    order by created_at desc limit 1;'
);

select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_create(uuid,jsonb)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches where user_id=uid and status=''active'') then',
  'if public.bf_trophy_wars_user_has_active_match(uid) then'
);

select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_coop_lobby_create(uuid,text,jsonb)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches'||chr(10)||
  '      where status=''active'' and (user_id=uid or co_op_user_id=uid)) then',
  'if public.bf_trophy_wars_user_has_active_match(uid) then'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_coop_lobby_create(uuid,text,jsonb)'::regprocedure,
  'and not exists(select 1 from public.bf_trophy_wars_matches active'||chr(10)||
  '          where active.status=''active'' and (active.user_id=queued.host_user_id or active.co_op_user_id=queued.host_user_id))',
  'and not public.bf_trophy_wars_user_has_active_match(queued.host_user_id)'
);

select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_coop_lobby_start(uuid)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches'||chr(10)||
  '      where status=''active'' and (user_id=lobby.host_user_id'||chr(10)||
  '        or co_op_user_id=lobby.host_user_id'||chr(10)||
  '        or user_id=lobby.guest_user_id'||chr(10)||
  '        or co_op_user_id=lobby.guest_user_id)) then',
  'if public.bf_trophy_wars_user_has_active_match(lobby.host_user_id)'||chr(10)||
  '      or (lobby.guest_user_id is not null and public.bf_trophy_wars_user_has_active_match(lobby.guest_user_id)) then'
);

select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_coop_lobby_join(uuid,uuid,jsonb)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches'||chr(10)||
  '      where status=''active'' and (user_id=uid or co_op_user_id=uid)) then',
  'if public.bf_trophy_wars_user_has_active_match(uid) then'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_coop_lobby_invite(uuid,uuid)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches'||chr(10)||
  '      where status=''active'' and (user_id=p_friend_id or co_op_user_id=p_friend_id)) then',
  'if public.bf_trophy_wars_user_has_active_match(p_friend_id) then'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_invite(uuid,uuid)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches'||chr(10)||
  '      where status=''active'' and (user_id=p_friend_id or co_op_user_id=p_friend_id)) then',
  'if public.bf_trophy_wars_user_has_active_match(p_friend_id) then'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_join(uuid)'::regprocedure,
  'if exists(select 1 from public.bf_trophy_wars_matches'||chr(10)||
  '      where status=''active'' and (user_id=uid or co_op_user_id=uid)) then',
  'if public.bf_trophy_wars_user_has_active_match(uid) then'
);

-- An explicit forfeit always gives the departing player zero rewards.
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish(uuid,jsonb,text,boolean)'::regprocedure,
  'unearned_forfeit:=p_forfeited and knockouts<2 and base_hits<1;',
  'unearned_forfeit:=p_forfeited;'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)'::regprocedure,
  'unearned_forfeit boolean:=p_forfeited'||chr(10)||
  '    and greatest(0,coalesce((p_stats->>''knockouts'')::integer,0))<2'||chr(10)||
  '    and greatest(0,coalesce((p_stats->>''base_hits'')::integer,0))<1;',
  'unearned_forfeit boolean:=p_forfeited;'
);

-- Save every teammate who explicitly forfeits. A first leaver's bot takeover
-- continues for the remaining human; a second leaver ends the abandoned match.
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)'::regprocedure,
  $old$if p_action='forfeit' then
    if match_row.co_op_left_user_id is not null then raise exception 'A teammate already left this match'; end if;
    state_value:=state_value||jsonb_build_object(
      'co_op_status','bot',
      'co_op_left_user_id',uid,
      'last_event',jsonb_build_object('kind','co_op_bot_takeover',
        'message','A teammate left the match. The bot has taken control of their trophies.')
    );
    update public.bf_trophy_wars_matches set co_op_status='bot',co_op_left_user_id=uid,
      state=state_value,updated_at=clock_timestamp() where id=p_match_id;
    state_value:=public.bf_trophy_wars_coop_bot_action(state_value);
    state_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
  elsif p_action='tick' then$old$,
  $new$if p_action='forfeit' then
    state_value:=state_value||jsonb_build_object(
      'co_op_forfeited_user_ids',
        coalesce(state_value->'co_op_forfeited_user_ids','[]'::jsonb)||jsonb_build_array(uid::text)
    );
    if match_row.co_op_left_user_id is not null
      or nullif(match_row.state->>'co_op_bot_user_id','') is not null then
      state_value:=state_value||jsonb_build_object(
        'winner','north',
        'co_op_left_user_id',coalesce(match_row.co_op_left_user_id,uid)::text,
        'last_event',jsonb_build_object('kind','player_forfeit',
          'message','A player forfeited the team match. The match ended and forfeited rewards were lost.')
      );
      update public.bf_trophy_wars_matches set co_op_status='bot',
        co_op_left_user_id=coalesce(match_row.co_op_left_user_id,uid),
        state=state_value,updated_at=clock_timestamp() where id=p_match_id;
    else
      state_value:=state_value||jsonb_build_object(
        'co_op_status','bot',
        'co_op_left_user_id',uid::text,
        'last_event',jsonb_build_object('kind','co_op_bot_takeover',
          'message','A teammate left and forfeited rewards. The bot has taken control of their trophies.')
      );
      update public.bf_trophy_wars_matches set co_op_status='bot',co_op_left_user_id=uid,
        state=state_value,updated_at=clock_timestamp() where id=p_match_id;
      state_value:=public.bf_trophy_wars_coop_bot_action(state_value);
      state_value:=public.bf_trophy_wars_resolve_board_rules(state_value);
    end if;
  elsif p_action='tick' then$new$
);

-- Ensure co-op payouts honor every recorded forfeit and that trophy XP does too.
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  '  left_stats jsonb;'||chr(10)||'  player_payouts jsonb:=''{}''::jsonb;',
  '  left_stats jsonb;'||chr(10)||
  '  forfeit_ids jsonb;'||chr(10)||
  '  player_payouts jsonb:=''{}''::jsonb;'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  '  left_id:=match_row.co_op_left_user_id;'||chr(10)||
  '  left_stats:=coalesce(p_state->''player_stats''->left_id::text,''{}''::jsonb);',
  '  left_id:=match_row.co_op_left_user_id;'||chr(10)||
  '  left_stats:=coalesce(p_state->''player_stats''->left_id::text,''{}''::jsonb);'||chr(10)||
  '  forfeit_ids:=coalesce(p_state->''co_op_forfeited_user_ids'','||
  'case when left_id is null then ''[]''::jsonb else jsonb_build_array(left_id::text) end);'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  'host_won:=p_winner=''south'' and left_id is distinct from host_id;',
  'host_won:=p_winner=''south'' and not (forfeit_ids ? host_id::text);'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  'case when left_id=host_id then left_stats else main_stats end,left_id=host_id',
  'coalesce(p_state->''player_stats''->host_id::text,main_stats),forfeit_ids ? host_id::text'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  'guest_won:=p_winner=''south'' and left_id is distinct from guest_id;',
  'guest_won:=p_winner=''south'' and not (forfeit_ids ? guest_id::text);'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  'case when left_id=guest_id then left_stats else main_stats end,left_id=guest_id',
  'coalesce(p_state->''player_stats''->guest_id::text,main_stats),forfeit_ids ? guest_id::text'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  'if p_winner=''south'' and left_id is distinct from host_id then',
  'if host_won then'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_finish_coop(uuid,jsonb,text)'::regprocedure,
  'forfeited=(left_id is not null),status=''completed'',',
  'forfeited=(jsonb_array_length(forfeit_ids)>0),status=''completed'','
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_award_piece_xp()'::regprocedure,
  '  left_user uuid:=nullif(new.state->>''co_op_left_user_id'','''')::uuid;'||chr(10)||
  '  forfeiter_payout jsonb;',
  '  left_user uuid:=nullif(new.state->>''co_op_left_user_id'','''')::uuid;'||chr(10)||
  '  forfeited_users jsonb:=coalesce(new.state->''co_op_forfeited_user_ids'',''[]''::jsonb);'||chr(10)||
  '  forfeiter_payout jsonb;'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_award_piece_xp()'::regprocedure,
  'if new.forfeited and owner_id=coalesce(left_user,match_owner) then',
  'if new.forfeited and (owner_id=coalesce(left_user,match_owner) or forfeited_users ? owner_id::text) then'
);
select pg_temp.patch_trophy_wars_definition(
  'public.bf_trophy_wars_award_piece_xp()'::regprocedure,
  'won:=(new.state->>''winner''=''south'' and (left_user is null or owner_id<>left_user));',
  'won:=(new.state->>''winner''=''south'' and owner_id is distinct from left_user'||
  ' and not (forfeited_users ? owner_id::text));'
);

drop function pg_temp.patch_trophy_wars_definition(regprocedure,text,text);

notify pgrst,'reload schema';
commit;
