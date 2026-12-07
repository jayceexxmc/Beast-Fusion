begin;

create table if not exists public.bf_care_page_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  last_seen_at timestamptz not null default clock_timestamp(),
  primary key (user_id, session_id)
);
create index if not exists bf_care_page_presence_recent
  on public.bf_care_page_presence(user_id, last_seen_at desc);
alter table public.bf_care_page_presence enable row level security;
revoke all on public.bf_care_page_presence from public, anon, authenticated;

create or replace function public.bf_care_page_presence_set(p_open boolean, p_session_id uuid)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_session_id is null then raise exception 'Care Den session is required'; end if;
  if p_open then
    insert into public.bf_care_page_presence(user_id,session_id,last_seen_at)
    values(uid,p_session_id,clock_timestamp())
    on conflict(user_id,session_id) do update set last_seen_at=excluded.last_seen_at;
    delete from public.bf_care_page_presence
      where user_id=uid and last_seen_at<clock_timestamp()-interval '5 minutes';
  else
    delete from public.bf_care_page_presence where user_id=uid and session_id=p_session_id;
  end if;
end
$$;
revoke all on function public.bf_care_page_presence_set(boolean,uuid) from public,anon;
grant execute on function public.bf_care_page_presence_set(boolean,uuid) to authenticated;

create or replace function public.bf_care_send_level_notice(p_user uuid,p_card uuid,p_level integer)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare notice_message uuid;pet_name text;
begin
  if p_user is null or p_card is null or p_level is null or p_level<1 then return; end if;
  if exists(
    select 1 from public.bf_care_page_presence s
    where s.user_id=p_user and s.last_seen_at>clock_timestamp()-interval '90 seconds'
  ) then return; end if;

  insert into public.bf_care_level_notifications(user_id,card_id,level)
  values(p_user,p_card,p_level) on conflict do nothing;
  if not found then return; end if;

  select coalesce(nullif(cp.nickname,''),nullif(c.shared_name,''),c.name)
    into pet_name
    from public.bf_companions cp join public.cards c on c.id=cp.card_id
    where cp.card_id=p_card and cp.user_id=p_user;
  if pet_name is null then raise exception 'Care Den pet not found'; end if;

  insert into public.bf_inbox_messages(sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
  values('Care Den',gen_random_uuid(),'player',p_user,'Care Den level-up ready',
    pet_name||' is ready to level up. Claim this pet''s level-up in the Care Den to receive its reward and resume passive XP.',
    '[]',jsonb_build_object('care_level_ready',true,'card_id',p_card,'level',p_level),'/minigames/care')
  returning id into notice_message;
  insert into public.bf_inbox_recipients(user_id,message_id) values(p_user,notice_message);
  update public.bf_care_level_notifications set message_id=notice_message
    where user_id=p_user and card_id=p_card and level=p_level;
end
$$;

create table if not exists public.bf_care_level_batch_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  action text not null check(action in ('claim_level','claim_slot_level')),
  request_payload jsonb not null,
  event jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
alter table public.bf_care_level_batch_receipts enable row level security;
revoke all on public.bf_care_level_batch_receipts from public,anon,authenticated;

create or replace function public.bf_care_claim_levels(p_action text,p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  req uuid:=nullif(p_payload->>'request_id','')::uuid;
  prior public.bf_care_level_batch_receipts;
  payload jsonb;
  inner_request uuid;
  result jsonb;
  current_state jsonb;
  current_progress jsonb;
  rewards jsonb:='[]'::jsonb;
  reward jsonb;
  slot_no integer;
  level_before integer;
  awarded_level integer;
  level_after integer;
  claimed integer:=0;
  more_ready boolean:=false;
  i integer;
  event jsonb;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_action is null or p_action not in ('claim_level','claim_slot_level') then raise exception 'Unknown level claim'; end if;
  if req is null then raise exception 'Request identity required'; end if;
  if p_action='claim_slot_level' then
    slot_no:=nullif(p_payload->>'slot_number','')::integer;
    if slot_no is null or slot_no<1 then raise exception 'Choose an assigned pet slot'; end if;
  end if;
  level_before:=nullif(p_payload->>'level','')::integer;
  if level_before is null then raise exception 'Current pet level is required'; end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text||':'||req::text,0));
  select * into prior from public.bf_care_level_batch_receipts
    where user_id=uid and request_id=req;
  if found then
    if prior.action<>p_action or prior.request_payload<>p_payload then
      raise exception 'Level claim retry must use the same request';
    end if;
    return jsonb_build_object('state',public.bf_care_state(),'event',prior.event);
  end if;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found'; end if;

  payload:=p_payload;
  for i in 1..25 loop
    inner_request:=md5(req::text||':care-level-batch:'||i::text)::uuid;
    payload:=payload||jsonb_build_object('request_id',inner_request);
    if i>1 then
      payload:=payload||jsonb_build_object('level',(current_progress->>'level')::integer);
      awarded_level:=(current_progress->>'level')::integer+1;
    else
      awarded_level:=level_before+1;
    end if;
    result:=public.bf_care_action(p_action,payload);
    current_state:=result->'state';
    reward:=result->'event'->'reward';
    if reward is null or reward='null'::jsonb then raise exception 'Level reward was not returned'; end if;
    rewards:=rewards||jsonb_build_array(jsonb_build_object('level',awarded_level,'reward',reward));
    claimed:=claimed+1;

    if p_action='claim_level' then
      current_progress:=current_state->'progress';
    else
      select item->'progress' into current_progress
        from jsonb_array_elements(coalesce(current_state->'pet_slots','[]'::jsonb)) as slots(item)
        where (item->>'slot_number')::integer=slot_no;
    end if;
    if current_progress is null then raise exception 'Pet progress was not returned'; end if;
    level_after:=(current_progress->>'level')::integer;
    more_ready:=coalesce((current_progress->>'ready')::boolean,false) and level_after<100000;
    if not more_ready or i=25 then exit; end if;
  end loop;

  event:=jsonb_build_object(
    'kind','level',
    'message',format('Claimed %s pet level%s (%s–%s).%s',claimed,case when claimed=1 then '' else 's' end,
      level_before+1,level_after,
      case when more_ready then ' More levels are ready; claim again to collect them.' else '' end),
    'level_before',level_before,'level_after',level_after,
    'levels_claimed',claimed,'more_levels_ready',more_ready,'level_rewards',rewards
  );
  insert into public.bf_care_level_batch_receipts(user_id,request_id,action,request_payload,event)
    values(uid,req,p_action,p_payload,event);
  return jsonb_build_object('state',current_state,'event',event);
end
$$;
revoke all on function public.bf_care_claim_levels(text,jsonb) from public,anon;
grant execute on function public.bf_care_claim_levels(text,jsonb) to authenticated;

select pg_notify('pgrst','reload schema');
commit;
