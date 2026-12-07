begin;

do $$
declare
  published_definition text:=pg_get_functiondef('public.bf_bible_devotional_complete(uuid,uuid,uuid,uuid)'::regprocedure);
  ai_definition text:=pg_get_functiondef('public.bf_ai_devotional_complete(uuid,uuid,uuid,uuid)'::regprocedure);
  progress_definition text:=pg_get_functiondef('public.bf_devotional_progress_state(uuid,integer)'::regprocedure);
begin
  if position('amount:=(done+1)*100;' in published_definition)=0
    or position('admin_daily_limit' in ai_definition)=0
    or position('(total+1)*100' in progress_definition)=0
  then
    raise exception 'Devotional reward definitions changed; inspect the live functions before applying migration 276';
  end if;
end $$;

create or replace function public.bf_bible_devotional_complete(p_user uuid,p_session uuid,p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb;d public.bf_devotionals;done integer;amount integer:=1000;
  before_level integer;after_level integer;new_total integer;finished_at timestamptz:=clock_timestamp();
begin
 if p_user is null or p_session is null or p_id is null or p_token is null then raise exception 'Open a published devotional before completing it';end if;
 perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user,0));
 select receipt into r from public.bf_devotional_completions where user_id=p_user and devotional_id=p_id;
 if r is not null then return r||jsonb_build_object('already_completed',true);end if;
 if not exists(select 1 from public.bf_devotional_read_sessions where user_id=p_user and session_id=p_session
  and devotional_id=p_id and reading_token=p_token and loaded_at>clock_timestamp()-interval '1 day')
 then raise exception 'Reopen this devotional before recording completion';end if;
 select * into d from public.bf_devotionals where id=p_id and published for share;
 if not found then raise exception 'This devotional is no longer published';end if;
 insert into public.bf_devotional_progress(user_id) values(p_user) on conflict do nothing;
 select completed_count into done from public.bf_devotional_progress where user_id=p_user for update;
 select level,total_xp+amount into before_level,new_total from public.profiles where id=p_user for update;
 if not found then raise exception 'Finish account setup before claiming';end if;
 after_level:=public.level_for_xp(new_total);
 update public.profiles set total_xp=new_total,level=after_level where id=p_user;
 perform public.bf_credit_coins(p_user,'devotional-completion:'||p_id,'bible',amount,
  jsonb_build_object('source','devotional_completion','devotional_id',p_id,'account_xp',amount,'ordinal',done+1));
 r:=jsonb_build_object('devotional_id',p_id,'title',d.title,'ordinal',done+1,'coins',amount,'account_xp',amount,
  'completed_at',finished_at,'level_before',before_level,'level_after',after_level);
 insert into public.bf_devotional_completions(user_id,devotional_id,ordinal,title,completed_at,receipt)
 values(p_user,p_id,done+1,d.title,finished_at,r);
 update public.bf_devotional_progress set completed_count=done+1 where user_id=p_user;
 return r||jsonb_build_object('already_completed',false);
end $$;

create or replace function public.bf_ai_devotional_complete(p_user uuid,p_session uuid,p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_ai_devotional_generations;r jsonb;done integer;amount integer:=1000;
  before_level integer;after_level integer;new_total integer;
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
  insert into public.bf_devotional_progress(user_id) values(p_user) on conflict do nothing;
  select completed_count into done from public.bf_devotional_progress where user_id=p_user for update;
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

create or replace function public.bf_devotional_progress_state(p_user uuid,p_page integer default 0) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare total integer;sharing boolean;entries jsonb;
begin
 if p_user is null then raise exception 'Sign in to view your devotional history';end if;
 if p_page is null or p_page<0 or p_page>100000 then raise exception 'Invalid history page';end if;
 select completed_count,show_public into total,sharing from public.bf_devotional_progress where user_id=p_user;
 total:=coalesce(total,0);
 select coalesce(jsonb_agg(row order by ordinal desc),'[]'::jsonb) into entries from (
  select c.ordinal,jsonb_build_object('devotional_id',c.devotional_id,'title',c.title,'ordinal',c.ordinal,
   'completed_at',c.completed_at,'coins',c.receipt->'coins','account_xp',c.receipt->'account_xp',
   'available',coalesce(d.published,false)) row
  from public.bf_devotional_completions c left join public.bf_devotionals d on d.id=c.devotional_id
  where c.user_id=p_user order by c.ordinal desc limit 20 offset p_page*20
 ) history;
 return jsonb_build_object('completed_count',total,'next_reward',1000,'show_public',coalesce(sharing,false),'entries',entries,'page',p_page);
end $$;

revoke all on function public.bf_bible_devotional_complete(uuid,uuid,uuid,uuid),
  public.bf_ai_devotional_complete(uuid,uuid,uuid,uuid),
  public.bf_devotional_progress_state(uuid,integer) from public,anon,authenticated;
grant execute on function public.bf_bible_devotional_complete(uuid,uuid,uuid,uuid),
  public.bf_ai_devotional_complete(uuid,uuid,uuid,uuid),
  public.bf_devotional_progress_state(uuid,integer) to service_role;
notify pgrst,'reload schema';
commit;
