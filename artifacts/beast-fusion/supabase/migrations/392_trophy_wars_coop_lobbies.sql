begin;

create table if not exists public.bf_trophy_wars_coop_lobbies (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  guest_request_id uuid,
  host_user_id uuid not null references public.profiles(id) on delete cascade,
  invited_user_id uuid references public.profiles(id) on delete set null,
  guest_user_id uuid references public.profiles(id) on delete set null,
  mode text not null check (mode in ('matchmaking','friend','bot')),
  status text not null default 'waiting'
    check (status in ('waiting','starting','started','cancelled','expired')),
  host_roster jsonb not null check (jsonb_typeof(host_roster)='array'),
  guest_roster jsonb check (guest_roster is null or jsonb_typeof(guest_roster)='array'),
  match_id uuid references public.bf_trophy_wars_matches(id) on delete set null,
  expires_at timestamptz not null default (clock_timestamp()+interval '15 minutes'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(host_user_id,request_id),
  unique(guest_user_id,guest_request_id)
);

create index if not exists bf_trophy_wars_coop_queue_idx
  on public.bf_trophy_wars_coop_lobbies(created_at)
  where mode='matchmaking' and status='waiting';
create unique index if not exists bf_trophy_wars_coop_host_lobby_idx
  on public.bf_trophy_wars_coop_lobbies(host_user_id)
  where status in ('waiting','starting');
create unique index if not exists bf_trophy_wars_coop_guest_match_idx
  on public.bf_trophy_wars_coop_lobbies(guest_user_id)
  where status in ('starting','started') and guest_user_id is not null;

alter table public.bf_trophy_wars_coop_lobbies enable row level security;
revoke all on public.bf_trophy_wars_coop_lobbies from public,anon,authenticated;

create table if not exists public.bf_trophy_wars_coop_create_context (
  request_id uuid primary key,
  host_user_id uuid not null,
  guest_user_id uuid,
  bot_partner boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
alter table public.bf_trophy_wars_coop_create_context enable row level security;
revoke all on public.bf_trophy_wars_coop_create_context from public,anon,authenticated;

do $$
declare
  definition text;
  old_class_limit text := $old_class_limit$
    if (select count(*) from jsonb_array_elements(p_roster) x where x->>'class'=class_name)
      > (rules->>'max_per_team')::integer then
      raise exception 'Your team has too many of one class';
    end if;
$old_class_limit$;
  new_class_limit text := $new_class_limit$
    if (select count(*) from jsonb_array_elements(p_roster) x
        where x->>'class'=class_name
          and coalesce(x->>'owner_user_id',uid::text)=coalesce(item->>'owner_user_id',uid::text)
          and coalesce(x->>'bot_partner','false')=coalesce(item->>'bot_partner','false'))
      > (rules->>'max_per_team')::integer then
      raise exception 'Your three-trophy team has too many of one class';
    end if;
$new_class_limit$;
  old_inventory text := $old_inventory$
  for req in
    select x->>'trophy_id' as trophy_id,
      count(*) filter(where x->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where x->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where x->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where x->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) x group by x->>'trophy_id'
  loop
    select p.quantity,p.invaluable_quantity,p.monochrome_quantity,
      c.name,c.image_path,c.id
    into inv
    from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
    where p.user_id=uid and p.trophy_id=req.trophy_id::uuid;
    if not found then raise exception 'Your team includes a trophy you do not own'; end if;
    if inv.quantity-inv.invaluable_quantity-inv.monochrome_quantity<req.standard_needed
      or inv.invaluable_quantity<req.invaluable_needed
      or inv.monochrome_quantity<req.monochrome_needed then
      raise exception 'Your team uses more copies than you own';
    end if;
    if req.gold_needed>0 and not exists(select 1 from public.bf_trophy_wars_trophy_progress
      where user_id=uid and trophy_id=req.trophy_id::uuid and gold_unlocked_at is not null) then
      raise exception 'Win with this trophy 20 times to unlock its Golden form';
    end if;
  end loop;
$old_inventory$;
  new_inventory text := $new_inventory$
  for req in
    select x->>'trophy_id' as trophy_id,
      case when bool_or(coalesce(x->>'bot_partner','false')='true') then null::uuid
        else coalesce(nullif(x->>'owner_user_id','')::uuid,uid) end as owner_user_id,
      bool_or(coalesce(x->>'bot_partner','false')='true') as bot_partner,
      count(*) filter(where x->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where x->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where x->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where x->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) x
    group by x->>'trophy_id',
      case when coalesce(x->>'bot_partner','false')='true' then null::uuid
        else coalesce(nullif(x->>'owner_user_id','')::uuid,uid) end
  loop
    if req.owner_user_id is distinct from uid and not req.bot_partner
      and not exists (
        select 1 from public.bf_trophy_wars_coop_create_context context_row
        where context_row.request_id=p_request_id
          and context_row.host_user_id in (uid,req.owner_user_id)
          and (context_row.guest_user_id is null or context_row.guest_user_id in (uid,req.owner_user_id))
      ) then
      raise exception 'A co-op teammate can only use their own trophies';
    end if;
    if req.bot_partner then
      if not exists (
        select 1 from public.bf_trophy_wars_coop_create_context context_row
        where context_row.request_id=p_request_id and context_row.bot_partner
          and context_row.host_user_id=uid
      ) then
        raise exception 'Bot trophies can only be selected by the co-op lobby';
      end if;
      if req.invaluable_needed>0 or req.monochrome_needed>0 or req.gold_needed>0
        or not exists(select 1 from public.bf_trophy_catalog c
          where c.id=req.trophy_id::uuid and c.active and c.is_public) then
        raise exception 'The bot team includes an unavailable trophy';
      end if;
      continue;
    end if;
    select p.quantity,p.invaluable_quantity,p.monochrome_quantity,
      c.name,c.image_path,c.id
    into inv
    from public.bf_player_trophies p join public.bf_trophy_catalog c on c.id=p.trophy_id
    where p.user_id=req.owner_user_id and p.trophy_id=req.trophy_id::uuid;
    if not found then raise exception 'A co-op teammate selected a trophy they do not own'; end if;
    if inv.quantity-inv.invaluable_quantity-inv.monochrome_quantity<req.standard_needed
      or inv.invaluable_quantity<req.invaluable_needed
      or inv.monochrome_quantity<req.monochrome_needed then
      raise exception 'A co-op teammate selected more copies than they own';
    end if;
    if req.gold_needed>0 and not exists(select 1 from public.bf_trophy_wars_trophy_progress
      where user_id=req.owner_user_id and trophy_id=req.trophy_id::uuid and gold_unlocked_at is not null) then
      raise exception 'Win with this trophy 20 times to unlock its Gold style';
    end if;
  end loop;
$new_inventory$;
  old_piece_owner text := $old_piece_owner$
      'id',gen_random_uuid()::text,'side','south','owner_user_id',uid,
$old_piece_owner$;
  new_piece_owner text := $new_piece_owner$
      'id',gen_random_uuid()::text,'side','south','owner_user_id',
      case when coalesce(item->>'bot_partner','false')='true' then 'trophy-bot'
        else coalesce(item->>'owner_user_id',uid::text) end,
$new_piece_owner$;
begin
  definition:=pg_get_functiondef('public.bf_trophy_wars_create(uuid,jsonb)'::regprocedure);
  if position(new_class_limit in definition)=0 then
    if position(old_class_limit in definition)=0 then raise exception 'Could not locate Trophy Wars class validation'; end if;
    definition:=replace(definition,old_class_limit,new_class_limit);
  end if;
  if position(new_inventory in definition)=0 then
    if position(old_inventory in definition)=0 then raise exception 'Could not locate Trophy Wars inventory validation'; end if;
    definition:=replace(definition,old_inventory,new_inventory);
  end if;
  if position(new_piece_owner in definition)=0 then
    if position(old_piece_owner in definition)=0 then raise exception 'Could not locate Trophy Wars piece ownership'; end if;
    definition:=replace(definition,old_piece_owner,new_piece_owner);
  end if;
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_bot_action(jsonb)'::regprocedure);
  if position('co_op_bot_user_id' in definition)=0 then
    if position('bot_id text:=p_state->>''co_op_left_user_id'';' in definition)=0 then
      raise exception 'Could not locate Trophy Wars co-op bot identity';
    end if;
    definition:=replace(definition,
      'bot_id text:=p_state->>''co_op_left_user_id'';',
      'bot_id text:=coalesce(p_state->>''co_op_bot_user_id'',p_state->>''co_op_left_user_id'');');
  end if;
  execute definition;
end
$$;

create or replace function public.bf_trophy_wars_coop_validate_roster(
  p_user_id uuid,p_roster jsonb
)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
  item jsonb;
  req record;
  inv record;
  rules jsonb;
begin
  if p_user_id is null or jsonb_typeof(p_roster)<>'array' or jsonb_array_length(p_roster)<>3 then
    raise exception 'Choose exactly three trophies for your co-op team';
  end if;
  for item in select value from jsonb_array_elements(p_roster) loop
    rules:=public.bf_trophy_wars_class_rules(item->>'class');
    if rules is null or coalesce(item->>'form','') not in ('standard','invaluable','monochrome','gold')
      or coalesce(item->>'trophy_id','') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception 'Choose a valid owned trophy and class for every co-op slot';
    end if;
    if (select count(*) from jsonb_array_elements(p_roster) x where x->>'class'=item->>'class')
      > (rules->>'max_per_team')::integer then
      raise exception 'Each player may use only one Defender and must follow the class limits';
    end if;
  end loop;
  for req in
    select x->>'trophy_id' as trophy_id,
      count(*) filter(where x->>'form' in ('standard','gold')) as standard_needed,
      count(*) filter(where x->>'form'='invaluable') as invaluable_needed,
      count(*) filter(where x->>'form'='monochrome') as monochrome_needed,
      count(*) filter(where x->>'form'='gold') as gold_needed
    from jsonb_array_elements(p_roster) x group by x->>'trophy_id'
  loop
    select p.quantity,p.invaluable_quantity,p.monochrome_quantity
      into inv from public.bf_player_trophies p
      where p.user_id=p_user_id and p.trophy_id=req.trophy_id::uuid;
    if not found then raise exception 'Your co-op team includes a trophy you do not own'; end if;
    if inv.quantity-inv.invaluable_quantity-inv.monochrome_quantity<req.standard_needed
      or inv.invaluable_quantity<req.invaluable_needed
      or inv.monochrome_quantity<req.monochrome_needed then
      raise exception 'Your co-op team uses more copies than you own';
    end if;
    if req.gold_needed>0 and not exists(
      select 1 from public.bf_trophy_wars_trophy_progress
      where user_id=p_user_id and trophy_id=req.trophy_id::uuid and gold_unlocked_at is not null
    ) then raise exception 'Win with this trophy 20 times to unlock its Gold style'; end if;
  end loop;
end
$$;
revoke all on function public.bf_trophy_wars_coop_validate_roster(uuid,jsonb) from public,anon,authenticated;

create or replace function public.bf_trophy_wars_coop_lobby_response(p_lobby_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
  host_name text;
  invited_name text;
  guest_name text;
begin
  select * into lobby from public.bf_trophy_wars_coop_lobbies where id=p_lobby_id;
  if lobby.id is null then raise exception 'This co-op lobby is no longer available'; end if;
  if uid not in (lobby.host_user_id,lobby.invited_user_id,lobby.guest_user_id) then
    raise exception 'You are not a member of this co-op lobby';
  end if;
  select username into host_name from public.profiles where id=lobby.host_user_id;
  if lobby.invited_user_id is not null then
    select username into invited_name from public.profiles where id=lobby.invited_user_id;
  end if;
  if lobby.guest_user_id is not null then
    select username into guest_name from public.profiles where id=lobby.guest_user_id;
  end if;
  return jsonb_build_object(
    'id',lobby.id,'mode',lobby.mode,'status',lobby.status,
    'host_name',coalesce(host_name,'Player'),'invited_name',invited_name,
    'guest_name',guest_name,'expires_at',lobby.expires_at,'match_id',lobby.match_id
  );
end
$$;
revoke all on function public.bf_trophy_wars_coop_lobby_response(uuid) from public,anon,authenticated;

create or replace function public.bf_trophy_wars_coop_lobby_state(p_lobby_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to view a co-op lobby'; end if;
  update public.bf_trophy_wars_coop_lobbies set status='expired',updated_at=clock_timestamp()
    where id=p_lobby_id and status='waiting' and expires_at<=clock_timestamp();
  return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_current()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby_id uuid;
begin
  if uid is null then raise exception 'Sign in to view your co-op lobby'; end if;
  update public.bf_trophy_wars_coop_lobbies set status='expired',updated_at=clock_timestamp()
    where status='waiting' and expires_at<=clock_timestamp()
      and (host_user_id=uid or invited_user_id=uid);
  select id into lobby_id from public.bf_trophy_wars_coop_lobbies
    where status in ('waiting','starting') and (host_user_id=uid or invited_user_id=uid)
    order by updated_at desc limit 1;
  if lobby_id is null then return null; end if;
  return public.bf_trophy_wars_coop_lobby_response(lobby_id);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_start(p_lobby_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
  host_roster jsonb;
  partner_roster jsonb;
  combined_roster jsonb;
  request_key uuid:=gen_random_uuid();
  create_result jsonb;
  match_id uuid;
  state_value jsonb;
  coop_status text;
  bot_key text:='trophy-bot';
begin
  select * into lobby from public.bf_trophy_wars_coop_lobbies
    where id=p_lobby_id for update;
  if lobby.id is null or lobby.status<>'starting' then
    raise exception 'This co-op lobby is not ready to start';
  end if;
  if uid not in (lobby.host_user_id,lobby.guest_user_id) then
    raise exception 'Only the lobby players can start this match';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=lobby.host_user_id
        or co_op_user_id=lobby.host_user_id
        or user_id=lobby.guest_user_id
        or co_op_user_id=lobby.guest_user_id)) then
    raise exception 'Finish or leave your active Trophy Wars match first';
  end if;
  perform public.bf_trophy_wars_coop_validate_roster(lobby.host_user_id,lobby.host_roster);
  if lobby.mode='bot' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'trophy_id',sample.trophy_id::text,'form','standard',
        'class',case sample.position when 1 then 'defender' when 2 then 'ranger' else 'all_rounder' end,
        'owner_user_id',bot_key,'bot_partner',true
      ) order by sample.position),'[]'::jsonb)
      into partner_roster
      from (
        select c.id as trophy_id,row_number() over(order by random()) as position
        from public.bf_trophy_catalog c where c.active and c.is_public
        order by random() limit 3
      ) sample;
    if jsonb_array_length(partner_roster)<>3 then
      raise exception 'Trophy Wars needs three active public trophies for the bot teammate';
    end if;
    coop_status:='bot';
  else
    if lobby.guest_user_id is null or lobby.guest_roster is null then
      raise exception 'Your teammate has not chosen three trophies yet';
    end if;
    perform public.bf_trophy_wars_coop_validate_roster(lobby.guest_user_id,lobby.guest_roster);
    partner_roster:=lobby.guest_roster;
    coop_status:='playing';
  end if;
  if not exists(select 1 from jsonb_array_elements(lobby.host_roster) x where x->>'class'='defender')
    and not exists(select 1 from jsonb_array_elements(partner_roster) x where x->>'class'='defender') then
    raise exception 'Your combined team needs at least one Defender';
  end if;
  select coalesce(jsonb_agg(
      item.value||jsonb_build_object('owner_user_id',lobby.host_user_id::text)
      order by item.ordinality
    ),'[]'::jsonb) into host_roster
    from jsonb_array_elements(lobby.host_roster) with ordinality item(value,ordinality);
  select host_roster||coalesce(jsonb_agg(
      item.value||jsonb_build_object('owner_user_id',
        case when lobby.mode='bot' then bot_key else lobby.guest_user_id::text end)
      order by item.ordinality
    ),'[]'::jsonb) into combined_roster
    from jsonb_array_elements(partner_roster) with ordinality item(value,ordinality);

  insert into public.bf_trophy_wars_coop_create_context(
    request_id,host_user_id,guest_user_id,bot_partner
  ) values(request_key,lobby.host_user_id,lobby.guest_user_id,lobby.mode='bot');
  create_result:=public.bf_trophy_wars_create(request_key,combined_roster,false);
  delete from public.bf_trophy_wars_coop_create_context where request_id=request_key;
  match_id:=(create_result->>'id')::uuid;
  select state into state_value from public.bf_trophy_wars_matches where id=match_id for update;
  state_value:=state_value||jsonb_build_object(
    'co_op_status',coop_status,
    'co_op_host_user_id',lobby.host_user_id,
    'co_op_user_id',lobby.guest_user_id,
    'co_op_left_user_id',null,
    'co_op_bot_user_id',case when lobby.mode='bot' then bot_key else null end,
    'co_op_moves',jsonb_build_object(
      lobby.host_user_id::text,0,
      case when lobby.mode='bot' then bot_key else lobby.guest_user_id::text end,0
    ),
    'turn_expires_at',clock_timestamp()+interval '10 seconds',
    'last_event',jsonb_build_object('kind','co_op_started',
      'message',case when lobby.mode='bot'
        then 'Your bot teammate is ready. You each control three trophies.'
        else 'Your teammate joined. You each control three trophies.' end)
  );
  update public.bf_trophy_wars_matches set
    user_id=lobby.host_user_id,co_op_user_id=lobby.guest_user_id,
    co_op_status=coop_status,state=state_value,updated_at=clock_timestamp()
    where id=match_id;
  insert into public.bf_trophy_wars_gems(user_id,balance)
    values(lobby.host_user_id,0) on conflict do nothing;
  if lobby.guest_user_id is not null then
    insert into public.bf_trophy_wars_gems(user_id,balance)
      values(lobby.guest_user_id,0) on conflict do nothing;
  end if;
  update public.bf_trophy_wars_coop_lobbies set
    status='started',match_id=match_id,updated_at=clock_timestamp()
    where id=p_lobby_id;
  return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
end
$$;
revoke all on function public.bf_trophy_wars_coop_lobby_start(uuid) from public,anon,authenticated;

create or replace function public.bf_trophy_wars_coop_lobby_create(
  p_request_id uuid,p_mode text,p_roster jsonb
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
  candidate public.bf_trophy_wars_coop_lobbies;
  created_lobby_id uuid;
begin
  if uid is null then raise exception 'Sign in to create a co-op lobby'; end if;
  if p_request_id is null or p_mode not in ('matchmaking','friend','bot') then
    raise exception 'Choose a valid co-op start option';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars-coop-queue',0));
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars:'||uid::text,1));
  select * into lobby from public.bf_trophy_wars_coop_lobbies
    where host_user_id=uid and request_id=p_request_id;
  if lobby.id is not null then
    if lobby.status='started' then return public.bf_trophy_wars_coop_lobby_response(lobby.id); end if;
    return public.bf_trophy_wars_coop_lobby_response(lobby.id);
  end if;
  select * into lobby from public.bf_trophy_wars_coop_lobbies
    where guest_user_id=uid and guest_request_id=p_request_id and status='started';
  if lobby.id is not null then return public.bf_trophy_wars_coop_lobby_response(lobby.id); end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=uid or co_op_user_id=uid)) then
    raise exception 'Finish or leave your active Trophy Wars match first';
  end if;
  update public.bf_trophy_wars_coop_lobbies set status='expired',updated_at=clock_timestamp()
    where status='waiting' and expires_at<=clock_timestamp();
  perform public.bf_trophy_wars_coop_validate_roster(uid,p_roster);
  if p_mode='matchmaking' then
    select * into candidate from public.bf_trophy_wars_coop_lobbies queued
      where queued.mode='matchmaking' and queued.status='waiting'
        and queued.host_user_id<>uid and queued.expires_at>clock_timestamp()
        and (exists(select 1 from jsonb_array_elements(queued.host_roster) x where x->>'class'='defender')
          or exists(select 1 from jsonb_array_elements(p_roster) x where x->>'class'='defender'))
        and not exists(select 1 from public.bf_trophy_wars_matches active
          where active.status='active' and (active.user_id=queued.host_user_id or active.co_op_user_id=queued.host_user_id))
      order by queued.created_at for update skip locked limit 1;
    if candidate.id is not null then
      update public.bf_trophy_wars_coop_lobbies set
        guest_user_id=uid,guest_request_id=p_request_id,guest_roster=p_roster,
        status='starting',updated_at=clock_timestamp()
        where id=candidate.id returning id into created_lobby_id;
      perform public.bf_trophy_wars_coop_lobby_start(created_lobby_id);
      return public.bf_trophy_wars_coop_lobby_response(created_lobby_id);
    end if;
  end if;
  insert into public.bf_trophy_wars_coop_lobbies(
    request_id,host_user_id,mode,status,host_roster
  ) values(
    p_request_id,uid,p_mode,case when p_mode='bot' then 'starting' else 'waiting' end,p_roster
  ) returning id into created_lobby_id;
  if p_mode='bot' then perform public.bf_trophy_wars_coop_lobby_start(created_lobby_id); end if;
  return public.bf_trophy_wars_coop_lobby_response(created_lobby_id);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_invite(
  p_lobby_id uuid,p_friend_id uuid
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
  sender_name text;
  message_id uuid;
begin
  if uid is null or p_friend_id is null or p_friend_id=uid then raise exception 'Choose a friend to invite'; end if;
  if not exists(select 1 from public.bf_friendships f where f.status='accepted'
      and ((f.requester_id=uid and f.addressee_id=p_friend_id)
        or (f.requester_id=p_friend_id and f.addressee_id=uid))) then
    raise exception 'You can only invite an accepted friend';
  end if;
  select * into lobby from public.bf_trophy_wars_coop_lobbies
    where id=p_lobby_id for update;
  if lobby.id is null or lobby.host_user_id<>uid or lobby.mode<>'friend'
    or lobby.status<>'waiting' or lobby.expires_at<=clock_timestamp() then
    raise exception 'This co-op lobby is no longer accepting invitations';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=p_friend_id or co_op_user_id=p_friend_id)) then
    raise exception 'Your friend already has an active Trophy Wars match';
  end if;
  select id into message_id from public.bf_inbox_messages
    where sender_id=uid and target_id=p_friend_id
      and request_payload->>'trophy_wars_lobby_invite'='true'
      and request_payload->>'lobby_id'=p_lobby_id::text;
  if message_id is not null then
    return jsonb_build_object('id',message_id,'sent',false,'already_sent',true);
  end if;
  select username into sender_name from public.profiles where id=uid;
  if sender_name is null then raise exception 'Your player profile is unavailable'; end if;
  update public.bf_trophy_wars_coop_lobbies set invited_user_id=p_friend_id,updated_at=clock_timestamp()
    where id=p_lobby_id;
  insert into public.bf_inbox_messages(
    sender_id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path
  ) values (
    uid,sender_name,gen_random_uuid(),'player',p_friend_id,
    'Trophy Wars · co-op lobby',
    sender_name||' invited you to choose three trophies and team up in Trophy Wars.',
    '[]'::jsonb,
    jsonb_build_object('trophy_wars_lobby_invite','true','lobby_id',p_lobby_id),
    '/minigames/trophy-wars?invite='||p_lobby_id::text
  ) returning id into message_id;
  insert into public.bf_inbox_recipients(user_id,message_id) values(p_friend_id,message_id);
  return jsonb_build_object('id',message_id,'sent',true,'already_sent',false);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_join(
  p_lobby_id uuid,p_request_id uuid,p_roster jsonb
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
begin
  if uid is null or p_lobby_id is null or p_request_id is null then
    raise exception 'Sign in and choose three trophies to join';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars-coop-queue',0));
  perform pg_advisory_xact_lock(hashtextextended('trophy-wars:'||uid::text,1));
  select * into lobby from public.bf_trophy_wars_coop_lobbies where id=p_lobby_id for update;
  if lobby.id is null then raise exception 'This co-op invitation is no longer available'; end if;
  if lobby.status='started' and lobby.guest_user_id=uid then
    return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
  end if;
  if lobby.mode<>'friend' or lobby.status<>'waiting'
    or lobby.invited_user_id is distinct from uid or lobby.expires_at<=clock_timestamp() then
    raise exception 'This co-op invitation is no longer available';
  end if;
  if exists(select 1 from public.bf_trophy_wars_matches
      where status='active' and (user_id=uid or co_op_user_id=uid)) then
    raise exception 'Finish or leave your active Trophy Wars match first';
  end if;
  perform public.bf_trophy_wars_coop_validate_roster(uid,p_roster);
  update public.bf_trophy_wars_coop_lobbies set
    guest_user_id=uid,guest_request_id=p_request_id,guest_roster=p_roster,
    status='starting',updated_at=clock_timestamp()
    where id=p_lobby_id;
  perform public.bf_trophy_wars_coop_lobby_start(p_lobby_id);
  return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
end
$$;

create or replace function public.bf_trophy_wars_coop_lobby_cancel(p_lobby_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  lobby public.bf_trophy_wars_coop_lobbies;
begin
  select * into lobby from public.bf_trophy_wars_coop_lobbies
    where id=p_lobby_id for update;
  if lobby.id is null or lobby.host_user_id<>uid or lobby.status<>'waiting' then
    raise exception 'This co-op lobby cannot be cancelled';
  end if;
  update public.bf_trophy_wars_coop_lobbies set status='cancelled',updated_at=clock_timestamp()
    where id=p_lobby_id;
  return public.bf_trophy_wars_coop_lobby_response(p_lobby_id);
end
$$;

revoke all on function public.bf_trophy_wars_coop_lobby_state(uuid),
  public.bf_trophy_wars_coop_lobby_current(),
  public.bf_trophy_wars_coop_lobby_create(uuid,text,jsonb),
  public.bf_trophy_wars_coop_lobby_invite(uuid,uuid),
  public.bf_trophy_wars_coop_lobby_join(uuid,uuid,jsonb),
  public.bf_trophy_wars_coop_lobby_cancel(uuid)
from public,anon;
grant execute on function public.bf_trophy_wars_coop_lobby_state(uuid),
  public.bf_trophy_wars_coop_lobby_current(),
  public.bf_trophy_wars_coop_lobby_create(uuid,text,jsonb),
  public.bf_trophy_wars_coop_lobby_invite(uuid,uuid),
  public.bf_trophy_wars_coop_lobby_join(uuid,uuid,jsonb),
  public.bf_trophy_wars_coop_lobby_cancel(uuid)
to authenticated;

notify pgrst,'reload schema';
commit;
