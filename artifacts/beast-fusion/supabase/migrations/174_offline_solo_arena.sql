begin;

create table public.bf_solo_offline_sessions (
  session_id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.matches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active','completed')),
  expires_at timestamptz not null,
  completion_request uuid,
  completion_result jsonb,
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index bf_solo_offline_sessions_user on public.bf_solo_offline_sessions(user_id,expires_at);
alter table public.bf_solo_offline_sessions enable row level security;
revoke all on public.bf_solo_offline_sessions from public,anon,authenticated;
grant all on public.bf_solo_offline_sessions to service_role;

create function public.bf_solo_offline_prepare(p_match_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  m public.matches;
  s public.bf_solo_offline_sessions;
  expires_value timestamptz;
begin
  if uid is null then raise exception 'Sign in is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select * into m from public.matches where id=p_match_id and owner_id=uid for update;
  if not found then raise exception 'Match not found'; end if;
  if m.status<>'active' or m.current_turn<>0 or jsonb_array_length(coalesce(m.turn_log,'[]'::jsonb))<>0 then
    raise exception 'Only a new, untouched solo match can be prepared for offline play';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(m.deck_snapshot->'participants') p
    where (p->>'seat')::integer=0 and coalesce((p->>'is_human')::boolean,false)
  ) or exists (
    select 1 from jsonb_array_elements(m.deck_snapshot->'participants') p
    where (p->>'seat')::integer<>0 and coalesce((p->>'is_human')::boolean,false)
  ) then
    raise exception 'Offline Arena matches must have one human and bot opponents only';
  end if;

  select * into s from public.bf_solo_offline_sessions
   where match_id=p_match_id and user_id=uid for update;
  if found then
    if s.status='completed' then raise exception 'This match was already completed'; end if;
    if s.expires_at<=clock_timestamp() then raise exception 'This offline match has expired'; end if;
    return jsonb_build_object('session_id',s.session_id,'expires_at',s.expires_at,'match',to_jsonb(m));
  end if;

  expires_value:=clock_timestamp()+interval '30 days';
  insert into public.bf_solo_offline_sessions(match_id,user_id,expires_at)
   values(p_match_id,uid,expires_value) returning * into s;
  -- Keep the existing recovery worker from auto-finishing a match that is
  -- intentionally being played offline. It becomes eligible again at expiry.
  update public.matches set last_action_at=expires_value where id=m.id returning * into m;
  return jsonb_build_object('session_id',s.session_id,'expires_at',s.expires_at,'match',to_jsonb(m));
end $$;

create function public.bf_solo_offline_complete(
  p_match_id uuid,p_session_id uuid,p_request_id uuid,p_card_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  s public.bf_solo_offline_sessions;
  m public.matches;
  result_value jsonb;
  i integer;
begin
  if uid is null then raise exception 'Sign in is required'; end if;
  if p_match_id is null or p_session_id is null or p_request_id is null
    or p_card_ids is null or cardinality(p_card_ids)<>6
    or exists(select 1 from unnest(p_card_ids) card_id where card_id is null) then
    raise exception 'Submit all six saved Arena turns';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select * into s from public.bf_solo_offline_sessions
   where session_id=p_session_id and match_id=p_match_id and user_id=uid for update;
  if not found then raise exception 'Offline Arena session not found'; end if;
  if s.status='completed' then
    if s.completion_request=p_request_id then return s.completion_result; end if;
    raise exception 'This offline Arena session was already settled';
  end if;
  if s.expires_at<=clock_timestamp() then raise exception 'This offline Arena session has expired'; end if;
  select * into m from public.matches where id=p_match_id and owner_id=uid for update;
  if not found or m.status<>'active' or m.current_turn<>0
    or jsonb_array_length(coalesce(m.turn_log,'[]'::jsonb))<>0 then
    raise exception 'This match is no longer available for offline settlement';
  end if;

  -- Reuse the authoritative live turn engine. Bot choices, score calculation,
  -- profile rewards, ranked records, and weekly standings stay server-owned.
  for i in 1..6 loop
    perform public.play_match_turn(p_match_id,p_card_ids[i],'[]'::jsonb,i);
  end loop;
  perform public.finish_match(p_match_id);
  select to_jsonb(x) into result_value from public.matches x where x.id=p_match_id;
  update public.bf_solo_offline_sessions set status='completed',
   completion_request=p_request_id,completion_result=result_value,
   completed_at=clock_timestamp() where session_id=p_session_id;
  return result_value;
end $$;

create function public.bf_solo_offline_cancel(p_match_id uuid,p_session_id uuid) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); s public.bf_solo_offline_sessions;
begin
  if uid is null then raise exception 'Sign in is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select * into s from public.bf_solo_offline_sessions
   where match_id=p_match_id and session_id=p_session_id and user_id=uid for update;
  if not found then return false; end if;
  if s.status='completed' then raise exception 'A completed offline match cannot be cancelled'; end if;
  delete from public.bf_solo_offline_sessions where session_id=s.session_id;
  update public.matches set last_action_at=clock_timestamp()
   where id=p_match_id and owner_id=uid and status='active';
  return true;
end $$;

revoke all on function public.bf_solo_offline_prepare(uuid),
  public.bf_solo_offline_complete(uuid,uuid,uuid,uuid[]),
  public.bf_solo_offline_cancel(uuid,uuid) from public,anon;
grant execute on function public.bf_solo_offline_prepare(uuid),
  public.bf_solo_offline_complete(uuid,uuid,uuid,uuid[]),
  public.bf_solo_offline_cancel(uuid,uuid) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
