begin;

create or replace function public.bf_devotional_list(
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
    or p_sort is null or p_sort not in ('recent','oldest','alphabetical','unread','author') then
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
    case when p_sort='author' then sort_author end asc nulls last,
    case when p_sort in ('author','alphabetical') then sort_title end asc nulls last,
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
      case when p_sort='author' then lower(d.author) end asc nulls last,
      case when p_sort in ('author','alphabetical') then lower(d.title) end asc nulls last,
      case when p_sort='oldest' then d.created_at end asc nulls last,
      case when p_sort in ('recent','unread') then d.created_at end desc nulls last,
      lower(d.author),d.id
    limit page_size offset p_page*page_size
  ) entries;

  return jsonb_build_object('entries',results,'authors',authors,'total',total,'page',p_page,'page_size',page_size);
end $$;

notify pgrst, 'reload schema';
commit;
