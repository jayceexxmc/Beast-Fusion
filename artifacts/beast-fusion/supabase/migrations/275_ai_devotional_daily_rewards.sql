begin;

-- Store only generation identity, title, and reward state. Generated devotional
-- text stays temporary in the API response and is not added to the library.
create table public.bf_ai_devotional_generations (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  devotional_id uuid not null default gen_random_uuid(),
  generation_day date not null,
  status text not null default 'reserved' check (status in ('reserved','issued')),
  title text,
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  reward_day date,
  completion_receipt jsonb,
  primary key (user_id,request_id),
  unique (user_id,devotional_id),
  check ((status='reserved' and title is null) or (status='issued' and title is not null))
);
create index bf_ai_devotional_generation_day on public.bf_ai_devotional_generations(user_id,generation_day,status);
alter table public.bf_ai_devotional_generations enable row level security;
revoke all on public.bf_ai_devotional_generations from public,anon,authenticated;

create function public.bf_ai_devotional_status(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  admin boolean;working boolean;already_created boolean;
begin
  if p_user is null or not exists(select 1 from public.profiles where id=p_user)
  then raise exception 'Finish account setup before creating a devotional';end if;
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;
  select exists(select 1 from public.bf_ai_devotional_generations
    where user_id=p_user and generation_day=today and status='reserved'
      and created_at>clock_timestamp()-interval '2 minutes') into working;
  select exists(select 1 from public.bf_ai_devotional_generations
    where user_id=p_user and generation_day=today and status='issued') into already_created;
  return jsonb_build_object(
    'is_admin',admin,
    'generating',working,
    'can_generate',admin or (not working and not already_created),
    'eastern_date',today
  );
end $$;

create function public.bf_ai_devotional_reserve(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  admin boolean;existing public.bf_ai_devotional_generations;
begin
  if p_user is null or p_request is null or not exists(select 1 from public.profiles where id=p_user)
  then raise exception 'Finish account setup before creating a devotional';end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-devotional:'||p_user::text||':'||today::text,0));
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;
  select * into existing from public.bf_ai_devotional_generations
    where user_id=p_user and request_id=p_request for update;
  if found then
    if existing.status='issued' then
      return jsonb_build_object('devotional_id',existing.devotional_id,'status','issued','is_admin',admin);
    end if;
    if existing.created_at>clock_timestamp()-interval '2 minutes' then
      return jsonb_build_object('devotional_id',existing.devotional_id,'status','reserved','is_admin',admin);
    end if;
    if not admin and exists(select 1 from public.bf_ai_devotional_generations
      where user_id=p_user and generation_day=today and status='issued')
    then raise exception 'You have already created today’s AI devotional. Create another after midnight Eastern.';end if;
    if not admin and exists(select 1 from public.bf_ai_devotional_generations
      where user_id=p_user and generation_day=today and status='reserved'
        and request_id<>p_request and created_at>clock_timestamp()-interval '2 minutes')
    then raise exception 'Your devotional is already being created. Please wait a moment.';end if;
    update public.bf_ai_devotional_generations set generation_day=today,created_at=clock_timestamp()
      where user_id=p_user and request_id=p_request returning * into existing;
    return jsonb_build_object('devotional_id',existing.devotional_id,'status','reserved','is_admin',admin);
  end if;

  delete from public.bf_ai_devotional_generations where user_id=p_user and status='reserved'
    and created_at<=clock_timestamp()-interval '2 minutes';
  if not admin then
    if exists(select 1 from public.bf_ai_devotional_generations
      where user_id=p_user and generation_day=today and status='issued')
    then raise exception 'You have already created today’s AI devotional. Create another after midnight Eastern.';end if;
    if exists(select 1 from public.bf_ai_devotional_generations
      where user_id=p_user and generation_day=today and status='reserved')
    then raise exception 'Your devotional is already being created. Please wait a moment.';end if;
  end if;
  insert into public.bf_ai_devotional_generations(user_id,request_id,generation_day)
    values(p_user,p_request,today) returning * into existing;
  return jsonb_build_object('devotional_id',existing.devotional_id,'status','reserved','is_admin',admin);
end $$;

create function public.bf_ai_devotional_issue(p_user uuid,p_session uuid,p_request uuid,p_title text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_ai_devotional_generations;token uuid:=gen_random_uuid();admin boolean;
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
begin
  if p_user is null or p_session is null or p_request is null or p_title is null
    or length(trim(p_title)) not between 1 and 100
  then raise exception 'The generated devotional could not be registered';end if;
  select * into g from public.bf_ai_devotional_generations
    where user_id=p_user and request_id=p_request for update;
  if not found or g.completed_at is not null then raise exception 'This devotional request is no longer available';end if;
  if g.status='issued' and g.title is distinct from trim(p_title)
  then raise exception 'This devotional request has already been used';end if;
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;
  update public.bf_ai_devotional_generations set status='issued',title=trim(p_title)
    where user_id=p_user and request_id=p_request returning * into g;
  insert into public.bf_devotional_read_sessions(user_id,session_id,devotional_id,reading_token)
    values(p_user,p_session,g.devotional_id,token);
  return jsonb_build_object('devotional_id',g.devotional_id,'reading_token',token,
    'completed_at',g.completed_at,'is_admin',admin,'can_generate',admin,'eastern_date',today);
end $$;

create function public.bf_ai_devotional_release(p_user uuid,p_request uuid) returns void
language sql security definer set search_path=public,pg_temp as $$
  delete from public.bf_ai_devotional_generations
    where user_id=p_user and request_id=p_request and status='reserved' and completed_at is null
$$;

create function public.bf_ai_devotional_complete(p_user uuid,p_session uuid,p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_ai_devotional_generations;r jsonb;done integer;amount integer;
  before_level integer;after_level integer;new_total integer;admin boolean;
  today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  finished_at timestamptz:=clock_timestamp();
begin
  if p_user is null or p_session is null or p_id is null or p_token is null
  then raise exception 'Open a generated devotional before completing it';end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
  select * into g from public.bf_ai_devotional_generations
    where user_id=p_user and devotional_id=p_id for update;
  if not found or g.status<>'issued' then raise exception 'This generated devotional is no longer available';end if;
  if g.completion_receipt is not null
  then return g.completion_receipt||jsonb_build_object('already_completed',true);end if;
  if not exists(select 1 from public.bf_devotional_read_sessions where user_id=p_user and session_id=p_session
    and devotional_id=p_id and reading_token=p_token and loaded_at>clock_timestamp()-interval '1 day')
  then raise exception 'Reopen this generated devotional before recording completion';end if;
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;

  -- Admins can generate freely, but only one AI completion reward per Eastern day.
  if admin and exists(select 1 from public.bf_ai_devotional_generations
    where user_id=p_user and reward_day=today) then
    r:=jsonb_build_object('devotional_id',p_id,'title',g.title,'coins',0,'account_xp',0,
      'rewarded',false,'reward_reason','admin_daily_limit','completed_at',finished_at);
    update public.bf_ai_devotional_generations set completed_at=finished_at,completion_receipt=r
      where user_id=p_user and devotional_id=p_id;
    return r||jsonb_build_object('already_completed',false);
  end if;

  insert into public.bf_devotional_progress(user_id) values(p_user) on conflict do nothing;
  select completed_count into done from public.bf_devotional_progress where user_id=p_user for update;
  amount:=(done+1)*100;
  select level,total_xp+amount into before_level,new_total from public.profiles where id=p_user for update;
  if not found then raise exception 'Finish account setup before claiming';end if;
  after_level:=public.level_for_xp(new_total);
  update public.profiles set total_xp=new_total,level=after_level where id=p_user;
  perform public.bf_credit_coins(p_user,'devotional-completion:'||p_id,'bible',amount,
    jsonb_build_object('source','ai_devotional_completion','devotional_id',p_id,
      'account_xp',amount,'ordinal',done+1));
  r:=jsonb_build_object('devotional_id',p_id,'title',g.title,'ordinal',done+1,
    'coins',amount,'account_xp',amount,'rewarded',true,'completed_at',finished_at,
    'level_before',before_level,'level_after',after_level);
  insert into public.bf_devotional_completions(user_id,devotional_id,ordinal,title,completed_at,receipt)
    values(p_user,p_id,done+1,g.title,finished_at,r);
  update public.bf_devotional_progress set completed_count=done+1 where user_id=p_user;
  update public.bf_ai_devotional_generations set completed_at=finished_at,reward_day=today,completion_receipt=r
    where user_id=p_user and devotional_id=p_id;
  return r||jsonb_build_object('already_completed',false);
end $$;

revoke all on function public.bf_ai_devotional_status(uuid),
  public.bf_ai_devotional_reserve(uuid,uuid),public.bf_ai_devotional_issue(uuid,uuid,uuid,text),
  public.bf_ai_devotional_release(uuid,uuid),public.bf_ai_devotional_complete(uuid,uuid,uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.bf_ai_devotional_status(uuid),
  public.bf_ai_devotional_reserve(uuid,uuid),public.bf_ai_devotional_issue(uuid,uuid,uuid,text),
  public.bf_ai_devotional_release(uuid,uuid),public.bf_ai_devotional_complete(uuid,uuid,uuid,uuid)
  to service_role;
notify pgrst,'reload schema';
commit;
