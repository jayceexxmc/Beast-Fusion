begin;
create table public.bf_devotional_progress (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 completed_count integer not null default 0 check(completed_count>=0),
 show_public boolean not null default false
);
create table public.bf_devotional_read_sessions (
 user_id uuid not null references public.profiles(id) on delete cascade,
 session_id uuid not null,
 devotional_id uuid not null,
 reading_token uuid not null,
 loaded_at timestamptz not null default clock_timestamp(),
 primary key(user_id,reading_token)
);
create index bf_devotional_read_session_lookup on public.bf_devotional_read_sessions(user_id,session_id,devotional_id);
-- Deliberately keep immutable title/ID snapshots if an admin later removes a devotional.
create table public.bf_devotional_completions (
 user_id uuid not null references public.profiles(id) on delete cascade,
 devotional_id uuid not null,
 ordinal integer not null check(ordinal>0),
 title text not null,
 completed_at timestamptz not null default clock_timestamp(),
 receipt jsonb not null,
 primary key(user_id,devotional_id),
 unique(user_id,ordinal)
);
alter table public.bf_devotional_progress enable row level security;
alter table public.bf_devotional_read_sessions enable row level security;
alter table public.bf_devotional_completions enable row level security;
revoke all on public.bf_devotional_progress,public.bf_devotional_read_sessions,public.bf_devotional_completions from public,anon,authenticated;

create or replace function public.bf_bible_devotional_load(p_user uuid,p_session uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.bf_devotionals;token uuid:=gen_random_uuid();finished_at timestamptz;
begin
 if p_user is null or p_session is null or not exists(select 1 from public.profiles where id=p_user)
 then raise exception 'Finish account setup before reading';end if;
 select * into d from public.bf_devotionals where id=p_id and published;
 if not found then raise exception 'This devotional is no longer published';end if;
 insert into public.bf_bible_progress(user_id) values(p_user) on conflict do nothing;
 insert into public.bf_bible_readers(user_id,session_id,loaded_at) values(p_user,p_session,clock_timestamp())
 on conflict(user_id,session_id) do update set loaded_at=excluded.loaded_at;
 delete from public.bf_bible_readers where user_id=p_user and loaded_at<clock_timestamp()-interval '1 day';
 insert into public.bf_devotional_read_sessions(user_id,session_id,devotional_id,reading_token)
 values(p_user,p_session,p_id,token);
 delete from public.bf_devotional_read_sessions where user_id=p_user and loaded_at<clock_timestamp()-interval '1 day';
 select completed_at into finished_at from public.bf_devotional_completions where user_id=p_user and devotional_id=p_id;
 return (to_jsonb(d)-'created_by'-'updated_by')||jsonb_build_object('reading_token',token,'completed_at',finished_at);
end $$;

create function public.bf_bible_devotional_random(p_user uuid,p_session uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare chosen uuid;
begin
 if p_user is null or p_session is null then raise exception 'Sign in to read';end if;
 select d.id into chosen from public.bf_devotionals d where d.published and not exists(
  select 1 from public.bf_devotional_completions c where c.user_id=p_user and c.devotional_id=d.id
 ) order by random() limit 1;
 if chosen is null then select id into chosen from public.bf_devotionals where published order by random() limit 1;end if;
 if chosen is null then return jsonb_build_object('devotional',null);end if;
 return jsonb_build_object('devotional',public.bf_bible_devotional_load(p_user,p_session,chosen));
end $$;

create function public.bf_bible_devotional_complete(p_user uuid,p_session uuid,p_id uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb;d public.bf_devotionals;done integer;amount integer;before_level integer;after_level integer;new_total integer;finished_at timestamptz:=clock_timestamp();
begin
 if p_user is null or p_session is null or p_id is null or p_token is null then raise exception 'Open a published devotional before completing it';end if;
 -- Share the game's economy lock: distinct completions and other rewards cannot race.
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
 amount:=(done+1)*100;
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

create function public.bf_devotional_progress_state(p_user uuid,p_page integer default 0) returns jsonb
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
 return jsonb_build_object('completed_count',total,'next_reward',(total+1)*100,'show_public',coalesce(sharing,false),'entries',entries,'page',p_page);
end $$;

create function public.bf_devotional_profile_state(p_user uuid,p_target uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.bf_devotional_progress;
begin
 if p_user is null or p_target is null then raise exception 'Sign in to view profiles';end if;
 select * into s from public.bf_devotional_progress where user_id=p_target;
 return jsonb_build_object('completed_count',case when p_user=p_target then coalesce(s.completed_count,0)
  when s.show_public then s.completed_count else null end);
end $$;

create function public.bf_devotional_sharing(p_user uuid,p_enabled boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_user is null or p_enabled is null then raise exception 'Choose whether to share your devotional count';end if;
 insert into public.bf_devotional_progress(user_id,show_public) values(p_user,p_enabled)
 on conflict(user_id) do update set show_public=excluded.show_public;
 return jsonb_build_object('show_public',p_enabled);
end $$;

-- Add completion badges without transferring long bodies into the library list.
create or replace function public.bf_devotional_list(p_search text default '',p_page integer default 0,p_admin boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare results jsonb;total integer;
begin
 if auth.uid() is null then raise exception 'Sign in to view devotionals';end if;
 if p_admin is null or (p_admin and not public.bf_is_admin()) then raise exception 'Catalog administrator access required';end if;
 if p_search is null or length(p_search)>160 or p_page is null or p_page<0 or p_page>100000 then raise exception 'Invalid devotional search';end if;
 select count(*) into total from public.bf_devotionals d where (p_admin or d.published) and d.title ilike '%'||p_search||'%';
 select coalesce(jsonb_agg(row order by updated_at desc,id),'[]'::jsonb) into results from (
  select d.id,d.updated_at,jsonb_build_object('id',d.id,'title',d.title,'excerpt',left(d.body,180),
   'published',d.published,'version',d.version,'updated_at',d.updated_at,'completed_at',c.completed_at) row
  from public.bf_devotionals d left join public.bf_devotional_completions c on c.devotional_id=d.id and c.user_id=auth.uid()
  where (p_admin or d.published) and d.title ilike '%'||p_search||'%'
  order by d.updated_at desc,d.id limit 20 offset p_page*20
 ) entries;
 return jsonb_build_object('entries',results,'total',total,'page',p_page);
end $$;

revoke all on function public.bf_bible_devotional_random(uuid,uuid),
 public.bf_bible_devotional_complete(uuid,uuid,uuid,uuid),public.bf_devotional_progress_state(uuid,integer),
 public.bf_devotional_profile_state(uuid,uuid),public.bf_devotional_sharing(uuid,boolean) from public,anon,authenticated;
grant execute on function public.bf_bible_devotional_random(uuid,uuid),
 public.bf_bible_devotional_complete(uuid,uuid,uuid,uuid),public.bf_devotional_progress_state(uuid,integer),
 public.bf_devotional_profile_state(uuid,uuid),public.bf_devotional_sharing(uuid,boolean) to service_role;
commit;
