begin;
create table public.bf_devotionals (
  id uuid primary key,
  title text not null check(length(btrim(title)) between 1 and 160),
  body text not null check(length(body)<=1000000 and length(btrim(body))>0),
  published boolean not null default false,
  version integer not null default 1 check(version>0),
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index bf_devotionals_published_order on public.bf_devotionals(published,updated_at desc,id);
alter table public.bf_devotionals enable row level security;
revoke all on public.bf_devotionals from public,anon,authenticated;

create function public.bf_devotional_list(p_search text default '',p_page integer default 0,p_admin boolean default false)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare results jsonb;total integer;
begin
  if auth.uid() is null then raise exception 'Sign in to view devotionals';end if;
  if p_admin is null or (p_admin and not public.bf_is_admin()) then raise exception 'Catalog administrator access required';end if;
  if p_search is null or length(p_search)>160 or p_page is null or p_page<0 or p_page>100000 then raise exception 'Invalid devotional search';end if;
  select count(*) into total from public.bf_devotionals d where (p_admin or d.published) and d.title ilike '%'||p_search||'%';
  select coalesce(jsonb_agg(row order by updated_at desc,id),'[]'::jsonb) into results from (
    select d.id,d.updated_at,jsonb_build_object('id',d.id,'title',d.title,'excerpt',left(d.body,180),
      'published',d.published,'version',d.version,'updated_at',d.updated_at) row
    from public.bf_devotionals d where (p_admin or d.published) and d.title ilike '%'||p_search||'%'
    order by d.updated_at desc,d.id limit 20 offset p_page*20
  ) entries;
  return jsonb_build_object('entries',results,'total',total,'page',p_page);
end $$;

create function public.bf_devotional_get(p_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.bf_devotionals;
begin
  if not public.bf_is_admin() then raise exception 'Catalog administrator access required';end if;
  select * into d from public.bf_devotionals where id=p_id;
  if not found then raise exception 'This devotional is no longer available';end if;
  return to_jsonb(d)-'created_by'-'updated_by';
end $$;

create function public.bf_devotional_save(p_id uuid,p_version integer,p_title text,p_body text,p_published boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.bf_devotionals;uid uuid:=auth.uid();
begin
  if not public.bf_is_admin() then raise exception 'Catalog administrator access required';end if;
  if p_id is null or p_version is null or p_version<0 or p_title is null or length(btrim(p_title)) not between 1 and 160
    or p_body is null or length(p_body)>1000000 or length(btrim(p_body))=0 or p_published is null
    then raise exception 'Enter a title (up to 160 characters) and text (up to 1,000,000 characters)';end if;
  perform pg_advisory_xact_lock(hashtextextended('devotional:'||p_id,0));
  select * into d from public.bf_devotionals where id=p_id for update;
  if not found then
    if p_version<>0 then raise exception 'This devotional was removed. Reload the list';end if;
    insert into public.bf_devotionals(id,title,body,published,created_by,updated_by)
      values(p_id,btrim(p_title),p_body,p_published,uid,uid);
  elsif d.title=btrim(p_title) and d.body=p_body and d.published=p_published and d.updated_by=uid then
    null; -- Retry of an already successful save.
  else
    if d.version<>p_version then raise exception 'This devotional changed. Reload before editing';end if;
    update public.bf_devotionals set title=btrim(p_title),body=p_body,published=p_published,
      version=version+1,updated_by=uid,updated_at=clock_timestamp() where id=p_id;
  end if;
  return public.bf_devotional_get(p_id);
end $$;

create function public.bf_devotional_delete(p_id uuid,p_version integer) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.bf_devotionals;
begin
  if not public.bf_is_admin() then raise exception 'Catalog administrator access required';end if;
  perform pg_advisory_xact_lock(hashtextextended('devotional:'||p_id,0));
  select * into d from public.bf_devotionals where id=p_id for update;
  if found then
    if p_version is distinct from d.version then raise exception 'This devotional changed. Reload before deleting';end if;
    delete from public.bf_devotionals where id=p_id;
  end if;
  return jsonb_build_object('deleted',true);
end $$;

-- Only the authenticated API service may mark a published devotional as loaded.
-- Reuse the existing reader lease and heartbeat; do not change the saved WEB position.
create function public.bf_bible_devotional_load(p_user uuid,p_session uuid,p_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.bf_devotionals;
begin
  if p_user is null or p_session is null or not exists(select 1 from public.profiles where id=p_user)
    then raise exception 'Finish account setup before reading';end if;
  select * into d from public.bf_devotionals where id=p_id and published;
  if not found then raise exception 'This devotional is no longer published';end if;
  insert into public.bf_bible_progress(user_id) values(p_user) on conflict do nothing;
  insert into public.bf_bible_readers(user_id,session_id,loaded_at) values(p_user,p_session,clock_timestamp())
    on conflict(user_id,session_id) do update set loaded_at=excluded.loaded_at;
  delete from public.bf_bible_readers where user_id=p_user and loaded_at<clock_timestamp()-interval '1 day';
  return to_jsonb(d)-'created_by'-'updated_by';
end $$;

revoke all on function public.bf_devotional_list(text,integer,boolean),public.bf_devotional_get(uuid),
 public.bf_devotional_save(uuid,integer,text,text,boolean),public.bf_devotional_delete(uuid,integer)
 from public,anon;
grant execute on function public.bf_devotional_list(text,integer,boolean),public.bf_devotional_get(uuid),
 public.bf_devotional_save(uuid,integer,text,text,boolean),public.bf_devotional_delete(uuid,integer) to authenticated;
revoke all on function public.bf_bible_devotional_load(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_bible_devotional_load(uuid,uuid,uuid) to service_role;
commit;
