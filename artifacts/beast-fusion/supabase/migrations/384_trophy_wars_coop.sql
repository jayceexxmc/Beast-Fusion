begin;

alter table public.bf_trophy_wars_matches
  add column if not exists co_op_status text not null default 'solo'
    check (co_op_status in ('solo','waiting','playing','bot')),
  add column if not exists co_op_invited_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists co_op_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists co_op_left_user_id uuid references public.profiles(id) on delete set null;

create unique index if not exists bf_trophy_wars_one_active_coop_match
  on public.bf_trophy_wars_matches(co_op_user_id)
  where status='active' and co_op_user_id is not null;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends', '/ranked#custom-card', '/fusion')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
    or action_path ~ '^/minigames/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/gladiator-pit[?]bet=[0-9a-f-]{36}$'
    or action_path ~ '^/online/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/trophy-wars[?]invite=[0-9a-f-]{36}$'
  );

create or replace function public.bf_trophy_wars_create(
  p_request_id uuid,p_roster jsonb,p_co_op boolean
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
  match_row public.bf_trophy_wars_matches;
  state_value jsonb;
begin
  if not coalesce(p_co_op,false) then
    return public.bf_trophy_wars_create(p_request_id,p_roster);
  end if;
  result:=public.bf_trophy_wars_create(p_request_id,p_roster);
  select * into match_row from public.bf_trophy_wars_matches
    where id=(result->>'id')::uuid for update;
  if match_row.co_op_status<>'solo' then
    return jsonb_build_object('id',match_row.id,'status',match_row.status,
      'state',match_row.state,'payout',match_row.payout,'already_applied',true);
  end if;
  state_value:=match_row.state||jsonb_build_object(
    'co_op_status','waiting',
    'co_op_host_user_id',uid,
    'co_op_user_id',null,
    'co_op_left_user_id',null,
    'co_op_moves',jsonb_build_object(uid::text,0),
    'turn_expires_at',null,
    'last_event',jsonb_build_object('kind','co_op_waiting','message','Invite a friend to join your team before the battle begins.')
  );
  update public.bf_trophy_wars_matches
    set state=state_value,co_op_status='waiting',updated_at=clock_timestamp()
    where id=match_row.id;
  return jsonb_build_object('id',match_row.id,'status',match_row.status,
    'state',state_value,'payout',match_row.payout,'already_applied',coalesce((result->>'already_applied')::boolean,false));
end
$$;

create or replace function public.bf_trophy_wars_invite(p_match_id uuid,p_friend_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  sender_name text;
  message_id uuid;
begin
  if uid is null then raise exception 'Sign in to invite a friend'; end if;
  if p_match_id is null or p_friend_id is null or p_friend_id=uid then
    raise exception 'Choose a friend to invite';
  end if;
  if not exists (
    select 1 from public.bf_friendships f
    where f.status='accepted'
      and ((f.requester_id=uid and f.addressee_id=p_friend_id)
        or (f.requester_id=p_friend_id and f.addressee_id=uid))
  ) then raise exception 'You can only invite an accepted friend'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars-invite:'||p_match_id::text,384));
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null or match_row.user_id<>uid
    or match_row.status<>'active' or match_row.co_op_status<>'waiting' then
    raise exception 'This Trophy Wars match is no longer accepting a teammate';
  end if;
  if match_row.created_at<clock_timestamp()-interval '30 minutes' then
    raise exception 'This invitation expired. Start a new co-op match.';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=p_friend_id or co_op_user_id=p_friend_id)) then
    raise exception 'Your friend already has an active Trophy Wars match';
  end if;
  select id into message_id from public.bf_inbox_messages
    where sender_id=uid and target_id=p_friend_id
      and request_payload->>'trophy_wars_invite'='true'
      and request_payload->>'match_id'=p_match_id::text;
  if message_id is not null then
    return jsonb_build_object('id',message_id,'sent',false,'already_sent',true);
  end if;
  select username into sender_name from public.profiles where id=uid;
  if sender_name is null then raise exception 'Your player profile is unavailable'; end if;
  update public.bf_trophy_wars_matches
    set co_op_invited_user_id=p_friend_id,updated_at=clock_timestamp()
    where id=p_match_id;
  update public.bf_trophy_wars_matches set state=(
    select state||jsonb_build_object('pieces',(
      select coalesce(jsonb_agg(
        case when piece.value->>'side'='south' then
          piece.value||jsonb_build_object('owner_user_id',
            case when piece.ordinality<=3 then uid::text else p_friend_id::text end)
        else piece.value end order by piece.ordinality
      ),'[]'::jsonb)
      from jsonb_array_elements(state->'pieces') with ordinality as piece(value,ordinality)
    ))
    from public.bf_trophy_wars_matches where id=p_match_id
  ),updated_at=clock_timestamp() where id=p_match_id;
  insert into public.bf_inbox_messages(
    sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
  ) values (
    uid,sender_name,gen_random_uuid(),'player',p_friend_id,
    'Trophy Wars · co-op invitation',
    sender_name||' invited you to team up in Trophy Wars. Open this message to join their match.',
    '[]'::jsonb,
    jsonb_build_object('trophy_wars_invite','true','match_id',p_match_id),
    '/minigames/trophy-wars?invite='||p_match_id::text
  ) returning id into message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(p_friend_id,message_id);
  return jsonb_build_object('id',message_id,'sent',true,'already_sent',false);
end
$$;

create or replace function public.bf_trophy_wars_join(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  state_value jsonb;
begin
  if uid is null then raise exception 'Sign in to join Trophy Wars'; end if;
  if p_match_id is null then raise exception 'This Trophy Wars invitation is invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars:'||uid::text,0));
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.id is null or match_row.status<>'active'
    or match_row.co_op_status<>'waiting'
    or match_row.co_op_invited_user_id is distinct from uid then
    raise exception 'This Trophy Wars invitation is no longer available';
  end if;
  if match_row.created_at<clock_timestamp()-interval '30 minutes' then
    raise exception 'This Trophy Wars invitation expired';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=uid or co_op_user_id=uid)) then
    raise exception 'Finish or leave your active Trophy Wars match first';
  end if;
  state_value:=match_row.state||jsonb_build_object(
    'co_op_status','playing',
    'co_op_user_id',uid,
    'co_op_moves',jsonb_build_object(match_row.user_id::text,0,uid::text,0),
    'player_stats',jsonb_build_object(
      match_row.user_id::text,jsonb_build_object('knockouts',0,'base_hits',0),
      uid::text,jsonb_build_object('knockouts',0,'base_hits',0)
    ),
    'turn_expires_at',clock_timestamp()+interval '10 seconds',
    'last_event',jsonb_build_object('kind','co_op_joined','message','Your teammate joined. You each control three trophies.')
  );
  update public.bf_trophy_wars_matches
    set co_op_user_id=uid,co_op_status='playing',state=state_value,updated_at=clock_timestamp()
    where id=p_match_id returning * into match_row;
  insert into public.bf_trophy_wars_gems(user_id,balance) values(uid,0) on conflict do nothing;
  return jsonb_build_object('id',match_row.id,'status',match_row.status,
    'state',match_row.state,'payout',match_row.payout,'already_applied',false);
end
$$;

create or replace function public.bf_trophy_wars_state()
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  current_week date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin
  if uid is null then raise exception 'Sign in to play Trophy Wars'; end if;
  select * into match_row from public.bf_trophy_wars_matches
    where user_id=uid or co_op_user_id=uid order by created_at desc limit 1;
  return jsonb_build_object(
    'current_user_id',uid,
    'gems',coalesce((select balance from public.bf_trophy_wars_gems where user_id=uid),0),
    'owned_trophies',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'image_path',c.image_path,'active',c.active,
      'created_at',c.created_at,'quantity',p.quantity,
      'invaluable_quantity',p.invaluable_quantity,'monochrome_quantity',p.monochrome_quantity)
      order by c.name,c.id),'[]'::jsonb)
      from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
      where p.user_id=uid and p.quantity>0),
    'trophy_progress',(select coalesce(jsonb_agg(jsonb_build_object(
      'trophy_id',trophy_id,'wins',wins,'gold_unlocked_at',gold_unlocked_at) order by trophy_id),'[]'::jsonb)
      from public.bf_trophy_wars_trophy_progress where user_id=uid),
    'teams',(select coalesce(jsonb_agg(jsonb_build_object('slot',slot,'name',name,'roster',roster,'updated_at',updated_at)
      order by slot),'[]'::jsonb) from public.bf_trophy_wars_teams where user_id=uid),
    'match',case when match_row.id is null then null else jsonb_build_object(
      'id',match_row.id,'status',match_row.status,'state',match_row.state,
      'co_op_status',match_row.co_op_status,'co_op_user_id',match_row.co_op_user_id,
      'co_op_invited_user_id',match_row.co_op_invited_user_id,
      'co_op_left_user_id',match_row.co_op_left_user_id,
      'payout',case when match_row.payout ? 'players'
        then match_row.payout->'players'->uid::text else match_row.payout end,
      'forfeited',match_row.forfeited,'created_at',match_row.created_at,'completed_at',match_row.completed_at) end,
    'week_start',current_week,
    'leaderboard',(select coalesce(jsonb_agg(jsonb_build_object(
      'position',ranked.position,'user_id',ranked.user_id,'username',ranked.username,
      'wins',ranked.wins,'knockouts',ranked.knockouts,'base_hits',ranked.base_hits,'score',ranked.score)
      order by ranked.position),'[]'::jsonb)
      from (
        select row_number() over(order by s.score desc,s.wins desc,s.updated_at asc,p.username asc) as position,
          s.user_id,p.username,s.wins,s.knockouts,s.base_hits,s.score
        from public.bf_trophy_wars_weekly_scores s
        join public.profiles p on p.id=s.user_id
        where s.week_start=current_week
        order by s.score desc,s.wins desc,s.updated_at asc,p.username asc
        limit 100
      ) ranked)
  );
end
$$;

create or replace function public.bf_trophy_wars_reward_coop_player(
  p_user_id uuid,p_match_id uuid,p_won boolean,p_stats jsonb,p_forfeited boolean
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  knockouts integer:=greatest(0,coalesce((p_stats->>'knockouts')::integer,0));
  base_hits integer:=greatest(0,coalesce((p_stats->>'base_hits')::integer,0));
  coin_amount integer;
  xp_amount integer;
  gem_amount integer;
  gem_index integer;
  week_value date:=date_trunc('week',clock_timestamp() at time zone 'America/New_York')::date;
begin
  coin_amount:=(case when p_won then 1000 else 300 end)+knockouts*100+base_hits*200;
  xp_amount:=(case when p_won then 600 else 200 end)+knockouts*100+base_hits*200;
  if p_forfeited and knockouts<2 and base_hits<1 then xp_amount:=0; end if;
  perform public.bf_credit_coins(p_user_id,
    'trophy-wars-coop:'||p_match_id::text||':'||p_user_id::text,'minigame',coin_amount,
    jsonb_build_object('game','trophy_wars','match_id',p_match_id,
      'outcome',case when p_won then 'south' else 'north' end,
      'knockouts',knockouts,'base_hits',base_hits,'forfeit',p_forfeited));
  if xp_amount>0 then
    update public.profiles set total_xp=total_xp+xp_amount,
      level=public.level_for_xp(total_xp+xp_amount) where id=p_user_id;
  end if;
  gem_amount:=case when p_won then 20 else 5 end;
  for gem_index in 1..(knockouts+base_hits) loop
    gem_amount:=gem_amount+case when p_won then 5+floor(random()*6)::integer else 1+floor(random()*4)::integer end;
  end loop;
  insert into public.bf_trophy_wars_gem_events(user_id,event_key,amount,details)
    values(p_user_id,'match:'||p_match_id::text,gem_amount,
      jsonb_build_object('match_id',p_match_id,'outcome',case when p_won then 'south' else 'north' end,
        'knockouts',knockouts,'base_hits',base_hits))
    on conflict(user_id,event_key) do nothing;
  if found then
    insert into public.bf_trophy_wars_gems(user_id,balance,updated_at)
      values(p_user_id,gem_amount,clock_timestamp())
      on conflict(user_id) do update set balance=bf_trophy_wars_gems.balance+excluded.balance,
        updated_at=clock_timestamp();
  else
    select amount into gem_amount from public.bf_trophy_wars_gem_events
      where user_id=p_user_id and event_key='match:'||p_match_id::text;
  end if;
  insert into public.bf_trophy_wars_weekly_scores(week_start,user_id,wins,knockouts,base_hits,score,updated_at)
    values(week_value,p_user_id,case when p_won then 1 else 0 end,knockouts,base_hits,
      (case when p_won then 1000 else 0 end)+knockouts*100+base_hits*200,clock_timestamp())
    on conflict(week_start,user_id) do update set
      wins=bf_trophy_wars_weekly_scores.wins+excluded.wins,
      knockouts=bf_trophy_wars_weekly_scores.knockouts+excluded.knockouts,
      base_hits=bf_trophy_wars_weekly_scores.base_hits+excluded.base_hits,
      score=bf_trophy_wars_weekly_scores.score+excluded.score,
      updated_at=clock_timestamp();
  return jsonb_build_object('winner',case when p_won then 'south' else 'north' end,
    'coins',coin_amount,'xp',xp_amount,'gems',gem_amount,'knockouts',knockouts,
    'base_hits',base_hits,'forfeited',p_forfeited);
end
$$;

create or replace function public.bf_trophy_wars_finish_coop(
  p_match_id uuid,p_state jsonb,p_winner text
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  match_row public.bf_trophy_wars_matches;
  host_id uuid;
  guest_id uuid;
  left_id uuid;
  main_stats jsonb:=coalesce(p_state->'stats'->'south','{}'::jsonb);
  left_stats jsonb;
  player_payouts jsonb:='{}'::jsonb;
  host_won boolean;
  guest_won boolean;
  trophy_piece jsonb;
  trophy_wins integer;
begin
  if p_winner not in ('north','south') then raise exception 'A completed match needs a winner'; end if;
  select * into match_row from public.bf_trophy_wars_matches where id=p_match_id for update;
  if match_row.payout is not null then return match_row.payout; end if;
  host_id:=match_row.user_id;
  guest_id:=match_row.co_op_user_id;
  left_id:=match_row.co_op_left_user_id;
  left_stats:=coalesce(p_state->'player_stats'->left_id::text,'{}'::jsonb);
  host_won:=p_winner='south' and left_id is distinct from host_id;
  player_payouts:=jsonb_set(player_payouts,array[host_id::text],
    public.bf_trophy_wars_reward_coop_player(host_id,p_match_id,host_won,
      case when left_id=host_id then left_stats else main_stats end,left_id=host_id),true);
  if guest_id is not null then
    guest_won:=p_winner='south' and left_id is distinct from guest_id;
    player_payouts:=jsonb_set(player_payouts,array[guest_id::text],
      public.bf_trophy_wars_reward_coop_player(guest_id,p_match_id,guest_won,
        case when left_id=guest_id then left_stats else main_stats end,left_id=guest_id),true);
  end if;
  if p_winner='south' and left_id is distinct from host_id then
    for trophy_piece in select value from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) value
      where value->>'side'='south' loop
      insert into public.bf_trophy_wars_trophy_progress(user_id,trophy_id,wins)
        values(host_id,(trophy_piece->>'trophy_id')::uuid,1)
        on conflict(user_id,trophy_id) do update set wins=bf_trophy_wars_trophy_progress.wins+1,
          updated_at=clock_timestamp()
        returning wins into trophy_wins;
      if trophy_wins>=20 then
        update public.bf_trophy_wars_trophy_progress
          set gold_unlocked_at=coalesce(gold_unlocked_at,clock_timestamp()),updated_at=clock_timestamp()
          where user_id=host_id and trophy_id=(trophy_piece->>'trophy_id')::uuid;
      end if;
    end loop;
  end if;
  update public.bf_trophy_wars_matches
    set state=p_state||jsonb_build_object('winner',p_winner,'payouts',player_payouts),
      payout=jsonb_build_object('co_op',true,'players',player_payouts),
      forfeited=(left_id is not null),status='completed',
      completed_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=p_match_id;
  return jsonb_build_object('co_op',true,'players',player_payouts);
end
$$;

create or replace function public.bf_trophy_wars_coop_bot_action(p_state jsonb)
returns jsonb language plpgsql volatile set search_path=public,pg_temp as $$
declare
  state_value jsonb:=p_state;
  bot_id text:=p_state->>'co_op_left_user_id';
  coop_moves jsonb:=coalesce(p_state->'co_op_moves','{}'::jsonb);
  attacker_id text;
  target_id text;
  target_base text;
  piece_id text;
  source_node text;
  target_node text;
  pieces_next jsonb;
begin
  if bot_id is null or state_value->>'winner' is not null
    or state_value->>'active_side'<>'south'
    or coalesce((coop_moves->>bot_id)::integer,0)>0
    or coalesce((state_value->>'moves_used')::integer,0)>=2 then
    return state_value;
  end if;
  if not coalesce((state_value->>'attack_used')::boolean,false) then
    select a.value->>'id',t.value->>'id',null::text
      into attacker_id,target_id,target_base
      from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
      join jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) t(value)
        on t.value->>'side'='north' and coalesce((t.value->>'hp')::integer,0)>0
      where a.value->>'side'='south' and a.value->>'owner_user_id'=bot_id
        and coalesce((a.value->>'hp')::integer,0)>0
        and public.bf_trophy_wars_node_distance(a.value->>'node_id',t.value->>'node_id',2)
          <=case when a.value->>'class'='ranger' then 2 else 1 end
      order by coalesce((t.value->>'hp')::integer,1),random() limit 1;
    if attacker_id is null then
      select a.value->>'id',null::text,'north'::text
        into attacker_id,target_id,target_base
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) a(value)
        where a.value->>'side'='south' and a.value->>'owner_user_id'=bot_id
          and a.value->>'class'<>'exploder'
          and coalesce((a.value->>'hp')::integer,0)>0
          and (a.value->>'node_id') ~ '^r0c[0-2]$'
        order by random() limit 1;
    end if;
    if attacker_id is not null then
      state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);
      state_value:=state_value||jsonb_build_object('attack_used',true);
    end if;
  end if;
  if state_value->>'winner' is null then
    select p.value->>'id',p.value->>'node_id',n.node_id
      into piece_id,source_node,target_node
      from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) p(value)
      cross join lateral (
        select 'r'||r::text||'c'||c::text as node_id,r as row,c as column
        from generate_series(0,6) r cross join generate_series(0,2) c
        where public.bf_trophy_wars_can_move(state_value,p.value,'r'||r::text||'c'||c::text)
      ) n
      where p.value->>'side'='south' and p.value->>'owner_user_id'=bot_id
        and coalesce((p.value->>'hp')::integer,0)>0
        and not exists(select 1 from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) x
          where x->>'node_id'=n.node_id and coalesce((x->>'hp')::integer,0)>0)
      order by case when n.row<substring(p.value->>'node_id' from '^r([0-6])c[0-2]$')::integer then 0 else 1 end,
        n.row,abs(n.column-substring(p.value->>'node_id' from '^r[0-6]c([0-2])$')::integer),random()
      limit 1;
    if piece_id is not null then
      select coalesce(jsonb_agg(case when value->>'id'=piece_id
        then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
        into pieces_next
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
      state_value:=state_value||jsonb_build_object('pieces',pieces_next,
        'last_event',jsonb_build_object('kind','coop_bot_move','piece_id',piece_id,'from',source_node,'to',target_node));
      state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
    end if;
  end if;
  coop_moves:=jsonb_set(coop_moves,array[bot_id],to_jsonb(1),true);
  state_value:=state_value||jsonb_build_object('co_op_moves',coop_moves,
    'moves_used',least(2,coalesce((state_value->>'moves_used')::integer,0)+1));
  return state_value;
end
$$;

create or replace function public.bf_trophy_wars_coop_action(
  p_match_id uuid,p_request_id uuid,p_action text,p_payload jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  match_row public.bf_trophy_wars_matches;
  receipt public.bf_trophy_wars_action_receipts;
  state_value jsonb;
  payout_value jsonb;
  piece jsonb;
  piece_id text:=p_payload->>'piece_id';
  target_node text:=p_payload->>'node_id';
  target_id text:=p_payload->>'target_id';
  target_base text:=p_payload->>'target_base';
  attacker_ids text[];
  pieces_next jsonb;
  coop_moves jsonb;
  player_stats jsonb;
  old_knockouts integer;
  old_base_hits integer;
  new_knockouts integer;
  new_base_hits integer;
  response jsonb;
begin
  if uid is null then raise exception 'Sign in to play Trophy Wars'; end if;
  if p_match_id is null or p_request_id is null then raise exception 'Restart that action and try again'; end if;
  select * into receipt from public.bf_trophy_wars_action_receipts
    where user_id=uid and request_id=p_request_id;
  if receipt.request_id is not null then return receipt.result; end if;
  select * into match_row from public.bf_trophy_wars_matches
    where id=p_match_id and (user_id=uid or co_op_user_id=uid) for update;
  if match_row.id is null then raise exception 'Trophy Wars match not found'; end if;
  if match_row.status='completed' then
    return jsonb_build_object('id',match_row.id,'status',match_row.status,'state',match_row.state,
      'payout',case when match_row.payout ? 'players' then match_row.payout->'players'->uid::text else match_row.payout end,
      'already_applied',true);
  end if;
  if match_row.co_op_status not in ('waiting','playing','bot') then
    raise exception 'This match is not a co-op game';
  end if;
  state_value:=match_row.state;
  if uid=match_row.co_op_left_user_id then raise exception 'You left this match; the bot is playing for you'; end if;
  if p_action not in ('move','attack','end_turn','forfeit','tick') then
    raise exception 'Choose a valid Trophy Wars action';
  end if;
  if match_row.co_op_status='waiting' then
    if p_action='tick' then
      return jsonb_build_object('id',match_row.id,'status',match_row.status,'state',state_value,'payout',null);
    end if;
    if p_action<>'forfeit' or uid<>match_row.user_id then
      raise exception 'Wait for your invited friend to join';
    end if;
    state_value:=state_value||jsonb_build_object('winner','north',
      'last_event',jsonb_build_object('kind','player_forfeit','message','You forfeited the co-op match before your friend joined.'));
    payout_value:=public.bf_trophy_wars_finish(p_match_id,state_value,'north',true);
    select state into state_value from public.bf_trophy_wars_matches where id=p_match_id;
    response:=jsonb_build_object('id',p_match_id,'status','completed','state',state_value,
      'payout',payout_value,'already_applied',false);
    insert into public.bf_trophy_wars_action_receipts(user_id,request_id,match_id,result)
      values(uid,p_request_id,p_match_id,response);
    return response;
  end if;
  if uid<>match_row.user_id and uid<>match_row.co_op_user_id then
    raise exception 'You are not a teammate in this match';
  end if;
  if p_action='forfeit' then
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
  elsif p_action='tick' then
    if state_value->>'active_side'<>'south'
      or coalesce((state_value->>'turn_expires_at')::timestamptz,clock_timestamp())>clock_timestamp() then
      return jsonb_build_object('id',match_row.id,'status',match_row.status,'state',state_value,'payout',null);
    end if;
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
      'co_op_moves',jsonb_build_object(match_row.user_id::text,0,match_row.co_op_user_id::text,0),
      'turn_expires_at',clock_timestamp(),
      'last_event',jsonb_build_object('kind','turn_expired','message','Your team turn expired.'));
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
  else
    if uid<>match_row.user_id and uid<>match_row.co_op_user_id then
      raise exception 'You are not a teammate in this match';
    end if;
    if state_value->>'active_side'<>'south' then raise exception 'Wait for your team turn'; end if;
    if coalesce((state_value->>'turn_expires_at')::timestamptz,clock_timestamp())<=clock_timestamp() then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
        'co_op_moves',jsonb_build_object(match_row.user_id::text,0,match_row.co_op_user_id::text,0),
        'turn_expires_at',clock_timestamp(),
        'last_event',jsonb_build_object('kind','turn_expired','message','Your team turn expired.'));
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    elsif p_action='move' then
      if coalesce((state_value->>'moves_used')::integer,0)>=2 then raise exception 'Your team has used both moves this turn'; end if;
      coop_moves:=coalesce(state_value->'co_op_moves','{}'::jsonb);
      if coalesce((coop_moves->>uid::text)::integer,0)>=1 then raise exception 'You have already moved this turn'; end if;
      select value into piece from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
        where value->>'id'=piece_id and value->>'side'='south'
          and value->>'owner_user_id'=uid::text and coalesce((value->>'hp')::integer,0)>0;
      if piece is null then raise exception 'Choose one of your three trophies still in the battle'; end if;
      if not public.bf_trophy_wars_can_move(state_value,piece,target_node) then
        raise exception 'That landing spot is not a legal move';
      end if;
      select coalesce(jsonb_agg(case when value->>'id'=piece_id
        then value||jsonb_build_object('node_id',target_node) else value end order by ordinal),'[]'::jsonb)
        into pieces_next
        from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
      coop_moves:=jsonb_set(coop_moves,array[uid::text],to_jsonb(1),true);
      state_value:=state_value||jsonb_build_object('pieces',pieces_next,'co_op_moves',coop_moves,
        'moves_used',coalesce((state_value->>'moves_used')::integer,0)+1,
        'turn_expires_at',clock_timestamp()+interval '10 seconds',
        'last_event',jsonb_build_object('kind','move','piece_id',piece_id,'from',piece->>'node_id','to',target_node));
      state_value:=public.bf_trophy_wars_collect_powerup(state_value,piece_id,target_node);
    elsif p_action='attack' then
      if coalesce((state_value->>'attack_used')::boolean,false) then raise exception 'Your team has already attacked this turn'; end if;
      select value into piece from jsonb_array_elements(coalesce(state_value->'pieces','[]'::jsonb)) value
        where value->>'id'=piece_id and value->>'side'='south'
          and value->>'owner_user_id'=uid::text and coalesce((value->>'hp')::integer,0)>0;
      if piece is null then raise exception 'Choose one of your active trophies to lead the attack'; end if;
      old_knockouts:=coalesce((state_value->'stats'->'south'->>'knockouts')::integer,0);
      old_base_hits:=coalesce((state_value->'stats'->'south'->>'base_hits')::integer,0);
      if target_base is not null then
        state_value:=public.bf_trophy_wars_apply_attack(state_value,piece_id,null,target_base);
      else
        if target_id is null then raise exception 'Choose an opposing trophy or base'; end if;
        if jsonb_typeof(p_payload->'attacker_ids')='array' then
          select array_agg(value order by ordinal) into attacker_ids
            from jsonb_array_elements_text(p_payload->'attacker_ids') with ordinality as attackers(value,ordinal);
        else
          attacker_ids:=array[piece_id];
        end if;
        if exists(select 1 from unnest(attacker_ids) a(id)
          where not exists(select 1 from jsonb_array_elements(state_value->'pieces') x
            where x->>'id'=a.id and x->>'side'='south' and coalesce((x->>'hp')::integer,0)>0)) then
          raise exception 'Only active allied trophies can attack together';
        end if;
        state_value:=public.bf_trophy_wars_apply_team_attack(state_value,attacker_ids,target_id);
      end if;
      new_knockouts:=coalesce((state_value->'stats'->'south'->>'knockouts')::integer,0);
      new_base_hits:=coalesce((state_value->'stats'->'south'->>'base_hits')::integer,0);
      player_stats:=coalesce(state_value->'player_stats','{}'::jsonb);
      player_stats:=jsonb_set(player_stats,array[uid::text],
        coalesce(player_stats->uid::text,'{"knockouts":0,"base_hits":0}'::jsonb)
          ||jsonb_build_object(
            'knockouts',coalesce((player_stats->uid::text->>'knockouts')::integer,0)+greatest(0,new_knockouts-old_knockouts),
            'base_hits',coalesce((player_stats->uid::text->>'base_hits')::integer,0)+greatest(0,new_base_hits-old_base_hits)
          ),true);
      state_value:=state_value||jsonb_build_object('player_stats',player_stats,'attack_used',true,
        'turn_expires_at',clock_timestamp()+interval '10 seconds');
    elsif p_action='end_turn' then
      state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
        'co_op_moves',jsonb_build_object(match_row.user_id::text,0,match_row.co_op_user_id::text,0));
      state_value:=public.bf_trophy_wars_bot_turn(state_value);
    end if;
  end if;
  if state_value->>'winner' is null and state_value->>'active_side'='south'
    and state_value->>'co_op_status'='bot' then
    state_value:=public.bf_trophy_wars_coop_bot_action(state_value);
  end if;
  if state_value->>'winner' is null and state_value->>'active_side'='south'
    and coalesce((state_value->>'moves_used')::integer,0)>=2
    and coalesce((state_value->>'attack_used')::boolean,false) then
    state_value:=state_value||jsonb_build_object('active_side','north','moves_used',0,'attack_used',false,
      'co_op_moves',jsonb_build_object(match_row.user_id::text,0,match_row.co_op_user_id::text,0));
    state_value:=public.bf_trophy_wars_bot_turn(state_value);
  end if;
  if state_value->>'winner' in ('north','south') then
    payout_value:=public.bf_trophy_wars_finish_coop(p_match_id,state_value,state_value->>'winner');
    select state,payout->'players'->uid::text into state_value,payout_value
      from public.bf_trophy_wars_matches where id=p_match_id;
  else
    update public.bf_trophy_wars_matches set state=state_value,updated_at=clock_timestamp() where id=p_match_id;
  end if;
  response:=jsonb_build_object('id',p_match_id,
    'status',case when state_value->>'winner' is null then 'active' else 'completed' end,
    'state',state_value,'payout',payout_value,'already_applied',false);
  insert into public.bf_trophy_wars_action_receipts(user_id,request_id,match_id,result)
    values(uid,p_request_id,p_match_id,response);
  return response;
end
$$;

revoke all on function public.bf_trophy_wars_create(uuid,jsonb,boolean),
  public.bf_trophy_wars_invite(uuid,uuid),public.bf_trophy_wars_join(uuid),
  public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean),
  public.bf_trophy_wars_finish_coop(uuid,jsonb,text),
  public.bf_trophy_wars_coop_bot_action(jsonb),
  public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)
  from public,anon;
grant execute on function public.bf_trophy_wars_create(uuid,jsonb,boolean),
  public.bf_trophy_wars_invite(uuid,uuid),public.bf_trophy_wars_join(uuid),
  public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)
  to authenticated;
revoke all on function public.bf_trophy_wars_state() from public,anon;
grant execute on function public.bf_trophy_wars_state() to authenticated;

notify pgrst,'reload schema';
commit;
