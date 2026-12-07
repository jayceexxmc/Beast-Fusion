begin;

alter table public.bf_devotionals
  add column author text not null default 'Unknown author'
  check (length(btrim(author)) between 1 and 120);

create index bf_devotionals_author_recent
  on public.bf_devotionals(published, author, updated_at desc, id);

drop function public.bf_devotional_list(text, integer, boolean);
create function public.bf_devotional_list(
  p_search text default '',
  p_page integer default 0,
  p_admin boolean default false,
  p_author text default null,
  p_sort text default 'recent'
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  results jsonb;
  authors jsonb;
  total integer;
  page_size integer:=case when p_admin then 20 else 7 end;
begin
  if auth.uid() is null then raise exception 'Sign in to view devotionals';end if;
  if p_admin is null or (p_admin and not public.bf_is_admin()) then raise exception 'Catalog administrator access required';end if;
  if p_search is null or length(p_search)>160 or p_page is null or p_page<0 or p_page>100000
    or (p_author is not null and (length(p_author)>120 or length(btrim(p_author))=0))
    or p_sort is null or p_sort not in ('recent','oldest','alphabetical','unread') then
    raise exception 'Invalid devotional search';
  end if;

  select coalesce(jsonb_agg(author_name order by lower(author_name),author_name),'[]'::jsonb)
    into authors
  from (
    select distinct d.author author_name
    from public.bf_devotionals d
    left join public.bf_devotional_completions c
      on c.devotional_id=d.id and c.user_id=auth.uid()
    where (p_admin or d.published)
      and d.title ilike '%'||p_search||'%'
      and (p_sort<>'unread' or c.completed_at is null)
  ) author_rows;

  select count(*) into total
  from public.bf_devotionals d
  left join public.bf_devotional_completions c
    on c.devotional_id=d.id and c.user_id=auth.uid()
  where (p_admin or d.published)
    and d.title ilike '%'||p_search||'%'
    and (p_author is null or d.author=p_author)
    and (p_sort<>'unread' or c.completed_at is null);

  select coalesce(jsonb_agg(row_data order by
    case when p_sort='alphabetical' then sort_title end asc nulls last,
    case when p_sort='oldest' then sort_created end asc nulls last,
    case when p_sort in ('recent','unread') then sort_created end desc nulls last,
    sort_author,id),'[]'::jsonb)
    into results
  from (
    select d.id,d.updated_at sort_updated,d.created_at sort_created,
      lower(d.title) sort_title,lower(d.author) sort_author,
      jsonb_build_object(
        'id',d.id,'title',d.title,'author',d.author,'excerpt',left(d.body,180),
        'published',d.published,'version',d.version,'updated_at',d.updated_at,
        'created_at',d.created_at,'completed_at',c.completed_at
      ) row_data
    from public.bf_devotionals d
    left join public.bf_devotional_completions c
      on c.devotional_id=d.id and c.user_id=auth.uid()
    where (p_admin or d.published)
      and d.title ilike '%'||p_search||'%'
      and (p_author is null or d.author=p_author)
      and (p_sort<>'unread' or c.completed_at is null)
    order by
      case when p_sort='alphabetical' then lower(d.title) end asc nulls last,
      case when p_sort='oldest' then d.created_at end asc nulls last,
      case when p_sort in ('recent','unread') then d.created_at end desc nulls last,
      lower(d.author),d.id
    limit page_size offset p_page*page_size
  ) entries;

  return jsonb_build_object('entries',results,'authors',authors,'total',total,'page',p_page,'page_size',page_size);
end $$;

drop function public.bf_devotional_save(uuid, integer, text, text, boolean);
create function public.bf_devotional_save(
  p_id uuid,
  p_version integer,
  p_title text,
  p_body text,
  p_published boolean,
  p_author text default 'Unknown author'
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.bf_devotionals;uid uuid:=auth.uid();
begin
  if not public.bf_is_admin() then raise exception 'Catalog administrator access required';end if;
  if p_id is null or p_version is null or p_version<0
    or p_title is null or length(btrim(p_title)) not between 1 and 160
    or p_body is null or length(p_body)>1000000 or length(btrim(p_body))=0
    or p_published is null
    or p_author is null or length(btrim(p_author)) not between 1 and 120 then
    raise exception 'Enter a title, author (up to 120 characters), and text (up to 1,000,000 characters)';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('devotional:'||p_id,0));
  select * into d from public.bf_devotionals where id=p_id for update;
  if not found then
    if p_version<>0 then raise exception 'This devotional was removed. Reload the list';end if;
    insert into public.bf_devotionals(id,title,body,published,author,created_by,updated_by)
      values(p_id,btrim(p_title),p_body,p_published,btrim(p_author),uid,uid);
  elsif d.title=btrim(p_title) and d.body=p_body and d.published=p_published
    and d.author=btrim(p_author) and d.updated_by=uid then
    null; -- Retry of an already successful save.
  else
    if d.version<>p_version then raise exception 'This devotional changed. Reload before editing';end if;
    update public.bf_devotionals set title=btrim(p_title),body=p_body,published=p_published,
      author=btrim(p_author),version=version+1,updated_by=uid,updated_at=clock_timestamp()
      where id=p_id;
  end if;
  return public.bf_devotional_get(p_id);
end $$;

grant execute on function public.bf_devotional_list(text,integer,boolean,text,text),
  public.bf_devotional_save(uuid,integer,text,text,boolean,text) to authenticated;
revoke all on function public.bf_devotional_list(text,integer,boolean,text,text),
  public.bf_devotional_save(uuid,integer,text,text,boolean,text) from public,anon;

notify pgrst, 'reload schema';
commit;
