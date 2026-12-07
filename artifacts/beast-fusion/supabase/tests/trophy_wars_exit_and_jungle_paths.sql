begin;

do $$
declare
  board jsonb:=public.bf_trophy_wars_map_art('jungle');
  state_value jsonb;
  result_value jsonb;
  saved_value jsonb;
  test_trophy_id uuid;
  solo_user uuid:=gen_random_uuid();
  bot_team_user uuid:=gen_random_uuid();
  host_user uuid:=gen_random_uuid();
  guest_user uuid:=gen_random_uuid();
  solo_match_id uuid:=gen_random_uuid();
  bot_match_id uuid:=gen_random_uuid();
  coop_match_id uuid:=gen_random_uuid();
  next_match_id uuid:=gen_random_uuid();
  host_stats jsonb:=jsonb_build_object('knockouts',3,'base_hits',1);
  guest_stats jsonb:=jsonb_build_object('knockouts',2,'base_hits',1);
  south_piece jsonb;
  north_piece jsonb;
  removed_node text;
  start_node text;
  reachable_count integer;
begin
  if not exists(select 1 from public.bf_trophy_catalog where active) then
    insert into public.bf_trophy_catalog(name,image_path,active,is_public)
    values('Trophy Wars SQL Fixture','catalog/trophy-wars-sql-fixture.webp',true,true);
  end if;
  select id into test_trophy_id from public.bf_trophy_catalog where active order by id limit 1;
  if test_trophy_id is null then raise exception 'Trophy Wars needs a catalog fixture'; end if;

  state_value:=board||jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-mover','side','north','class','all_rounder','node_id','r0c0','hp',1,'movement_bonus',0),
      jsonb_build_object('id','north-blocker','side','north','class','all_rounder','node_id','j4','hp',1,'movement_bonus',0)
    )
  );
  if not public.bf_trophy_wars_can_move(state_value,state_value->'pieces'->0,'j2') then
    raise exception 'Jungle Temple north-left route must bypass the occupied center';
  end if;
  state_value:=board||jsonb_build_object(
    'pieces',jsonb_build_array(
      jsonb_build_object('id','north-mover','side','north','class','all_rounder','node_id','r0c1','hp',1,'movement_bonus',0),
      jsonb_build_object('id','north-blocker','side','north','class','all_rounder','node_id','j4','hp',1,'movement_bonus',0)
    )
  );
  if not public.bf_trophy_wars_can_move(state_value,state_value->'pieces'->0,'j3') then
    raise exception 'Jungle Temple north-right route must bypass the occupied center';
  end if;
  for removed_node in
    select item->>'id' from jsonb_array_elements(board->'nodes') item
  loop
    select item->>'id' into start_node
    from jsonb_array_elements(board->'nodes') item
    where item->>'id'<>removed_node
    limit 1;
    with recursive reachable(node_id) as (
      select start_node
      union
      select case when edge.value->>0=reachable.node_id then edge.value->>1 else edge.value->>0 end
      from reachable
      cross join jsonb_array_elements(board->'edges') edge(value)
      where (edge.value->>0=reachable.node_id or edge.value->>1=reachable.node_id)
        and case when edge.value->>0=reachable.node_id then edge.value->>1 else edge.value->>0 end
          <> removed_node
    )
    select count(*) into reachable_count from reachable;
    if reachable_count<>jsonb_array_length(board->'nodes')-1 then
      raise exception 'Jungle Temple remains disconnected when landing spot % is occupied',removed_node;
    end if;
  end loop;

  insert into auth.users(id,email,raw_user_meta_data)
  values
    (solo_user,'tw-forfeit-solo-'||solo_user||'@game.test',jsonb_build_object('username','TWFS'||left(solo_user::text,8))),
    (bot_team_user,'tw-forfeit-bot-'||bot_team_user||'@game.test',jsonb_build_object('username','TWFB'||left(bot_team_user::text,8))),
    (host_user,'tw-forfeit-host-'||host_user||'@game.test',jsonb_build_object('username','TWFH'||left(host_user::text,8))),
    (guest_user,'tw-forfeit-guest-'||guest_user||'@game.test',jsonb_build_object('username','TWFG'||left(guest_user::text,8)));

  south_piece:=jsonb_build_object(
    'id','forfeiting-piece','side','south','owner_user_id',solo_user::text,
    'trophy_id',test_trophy_id::text,'trophy_name','Test Trophy','class','all_rounder',
    'form','standard','node_id','r6c0','hp',50,'max_hp',50,'knockouts',0
  );
  state_value:=public.bf_trophy_wars_map_art('ridgeback')||jsonb_build_object(
    'winner',null,'active_side','south','turn_number',1,'moves_used',0,
    'attacks_used',0,'attack_used',false,'turn_expires_at',clock_timestamp()+interval '1 minute',
    'base_hp',jsonb_build_object('north',3,'south',3),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',host_stats
    ),
    'pieces',jsonb_build_array(south_piece)
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state)
  values(solo_match_id,solo_user,gen_random_uuid(),state_value);
  perform set_config('request.jwt.claim.sub',solo_user::text,true);
  result_value:=public.bf_trophy_wars_action(solo_match_id,gen_random_uuid(),'forfeit','{}'::jsonb);
  if result_value->>'status'<>'completed'
    or coalesce((result_value->'payout'->>'coins')::integer,-1)<>0
    or coalesce((result_value->'payout'->>'xp')::integer,-1)<>0
    or coalesce((result_value->'payout'->>'gems')::integer,-1)<>0 then
    raise exception 'Solo forfeits must end immediately with no rewards, regardless of prior effort';
  end if;
  if exists (
    select 1 from public.bf_trophy_wars_trophy_progress
    where user_id=solo_user and trophy_id=test_trophy_id
  ) then
    raise exception 'A solo forfeiter must not gain trophy XP';
  end if;

  south_piece:=jsonb_build_object(
    'id','bot-team-piece','side','south','owner_user_id',bot_team_user::text,
    'trophy_id',test_trophy_id::text,'trophy_name','Test Trophy','class','all_rounder',
    'form','standard','node_id','r6c0','hp',50,'max_hp',50,'knockouts',0
  );
  state_value:=public.bf_trophy_wars_map_art('ridgeback')||jsonb_build_object(
    'winner',null,'active_side','north','turn_number',1,'moves_used',0,
    'attacks_used',0,'attack_used',true,'turn_expires_at',clock_timestamp()+interval '1 minute',
    'base_hp',jsonb_build_object('north',3,'south',3),
    'co_op_status','bot','co_op_host_user_id',bot_team_user::text,
    'co_op_bot_user_id','trophy-bot','stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',host_stats
    ),
    'player_stats',jsonb_build_object(bot_team_user::text,host_stats),
    'pieces',jsonb_build_array(south_piece)
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state,co_op_status)
  values(bot_match_id,bot_team_user,gen_random_uuid(),state_value,'bot');
  perform set_config('request.jwt.claim.sub',bot_team_user::text,true);
  result_value:=public.bf_trophy_wars_coop_action(
    bot_match_id,gen_random_uuid(),'forfeit','{}'::jsonb
  );
  if result_value->>'status'<>'completed'
    or result_value->'state'->>'winner'<>'north'
    or coalesce((result_value->'payout'->>'coins')::integer,-1)<>0
    or coalesce((result_value->'payout'->>'xp')::integer,-1)<>0
    or coalesce((result_value->'payout'->>'gems')::integer,-1)<>0 then
    raise exception 'Forfeiting a match against a bot teammate must finish with zero rewards';
  end if;
  if exists (
    select 1 from public.bf_trophy_wars_trophy_progress
    where user_id=bot_team_user and trophy_id=test_trophy_id
  ) then
    raise exception 'A bot-team forfeiter must not gain trophy XP';
  end if;

  south_piece:=jsonb_build_object(
    'id','host-piece','side','south','owner_user_id',host_user::text,
    'trophy_id',test_trophy_id::text,'trophy_name','Test Trophy','class','all_rounder',
    'form','standard','node_id','r6c0','hp',50,'max_hp',50,'knockouts',0
  );
  north_piece:=jsonb_build_object(
    'id','north-piece','side','north','owner_user_id',null,
    'trophy_id',test_trophy_id::text,'trophy_name','Test Trophy','class','all_rounder',
    'form','standard','node_id','r0c0','hp',50,'max_hp',50,'knockouts',0
  );
  state_value:=public.bf_trophy_wars_map_art('ridgeback')||jsonb_build_object(
    'winner',null,'active_side','north','turn_number',1,'moves_used',0,
    'attacks_used',0,'attack_used',true,'turn_expires_at',clock_timestamp()+interval '1 minute',
    'base_hp',jsonb_build_object('north',3,'south',3),
    'co_op_status','playing','co_op_host_user_id',host_user::text,
    'co_op_user_id',guest_user::text,'co_op_moves',jsonb_build_object(
      host_user::text,0,guest_user::text,0
    ),
    'stats',jsonb_build_object(
      'north',jsonb_build_object('knockouts',0,'base_hits',0),
      'south',host_stats
    ),
    'player_stats',jsonb_build_object(
      host_user::text,host_stats,guest_user::text,guest_stats
    ),
    'pieces',jsonb_build_array(south_piece,north_piece)
  );
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state,co_op_status,co_op_user_id)
  values(coop_match_id,host_user,gen_random_uuid(),state_value,'playing',guest_user);

  perform set_config('request.jwt.claim.sub',host_user::text,true);
  result_value:=public.bf_trophy_wars_coop_action(
    coop_match_id,gen_random_uuid(),'forfeit','{}'::jsonb
  );
  if result_value->>'status'<>'active'
    or public.bf_trophy_wars_user_has_active_match(host_user) then
    raise exception 'A departing human teammate must free their account while the match continues';
  end if;
  saved_value:=public.bf_trophy_wars_state();
  if coalesce(saved_value->'match','null'::jsonb)<>'null'::jsonb then
    raise exception 'The departed player should no longer be locked into the old active match';
  end if;

  -- This is the same active-match uniqueness constraint used by new-match creation.
  insert into public.bf_trophy_wars_matches(id,user_id,request_id,state)
  values(next_match_id,host_user,gen_random_uuid(),
    public.bf_trophy_wars_map_art('ridgeback')||jsonb_build_object('winner',null));

  perform set_config('request.jwt.claim.sub',guest_user::text,true);
  result_value:=public.bf_trophy_wars_coop_action(
    coop_match_id,gen_random_uuid(),'forfeit','{}'::jsonb
  );
  if result_value->>'status'<>'completed'
    or result_value->'state'->'co_op_forfeited_user_ids' is distinct from
      jsonb_build_array(host_user::text,guest_user::text) then
    raise exception 'A second teammate forfeit must close the abandoned match and retain both forfeits';
  end if;
  saved_value:=result_value->'payout';
  if coalesce((saved_value->>'coins')::integer,-1)<>0
    or coalesce((saved_value->>'xp')::integer,-1)<>0
    or coalesce((saved_value->>'gems')::integer,-1)<>0
    or coalesce((saved_value->>'forfeited')::boolean,false) is not true then
    raise exception 'The second teammate must also receive no rewards for forfeiting';
  end if;
  if exists (
    select 1 from public.bf_trophy_wars_trophy_progress
    where user_id in (host_user,guest_user) and trophy_id=test_trophy_id
  ) then
    raise exception 'Either forfeiting teammate must not gain trophy XP';
  end if;
  select payout->'players'->host_user::text into saved_value
    from public.bf_trophy_wars_matches where id=coop_match_id;
  if coalesce((saved_value->>'coins')::integer,-1)<>0
    or coalesce((saved_value->>'xp')::integer,-1)<>0
    or coalesce((saved_value->>'gems')::integer,-1)<>0
    or coalesce((saved_value->>'forfeited')::boolean,false) is not true then
    raise exception 'The first teammate must also remain fully forfeited when the match closes';
  end if;
  if exists (
    select 1 from public.bf_minigame_records
    where match_id in (solo_match_id,bot_match_id,coop_match_id)
  ) then
    raise exception 'Forfeits must not enter Trophy Wars minigame standings';
  end if;

  raise notice 'PASS Jungle Temple alternate exits, solo and co-op no-reward forfeits, and co-op requeue.';
end
$$;

rollback;
