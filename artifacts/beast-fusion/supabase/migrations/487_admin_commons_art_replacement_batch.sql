begin;
set local lock_timeout='5s';

create or replace function public.bf_admin_commons_art_random_replace_batch(
  p_search text default '',
  p_limit integer default 20,
  p_exclude text[] default '{}'::text[]
) returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare result jsonb; total bigint; pattern text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_limit is null or p_limit<1 or p_limit>20 or p_exclude is null
    or cardinality(p_exclude)>10000 or array_position(p_exclude,null) is not null
    or length(coalesce(p_search,''))>100 then
    raise exception 'Invalid art replacement batch filter';
  end if;

  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with all_entries as (
    select a.id::text id,'animal:'||a.id::text identity,
      coalesce(s.name,a.name) name,a.species,a.scientific_name,a.element,
      coalesce(s.rarity,a.rarity) rarity,coalesce(s.power,a.power) power,
      s.image_path shared_image_path,
      case when src.identity is null then null else jsonb_build_object(
        'source_provider',src.source_provider,'file_title',src.file_title,'artist',src.artist,
        'license_name',src.license_name,'license_url',src.license_url,
        'source_page_url',src.source_page_url,'source_image_url',src.source_image_url,
        'imported_at',src.imported_at
      ) end attribution
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    left join public.bf_commons_art_attributions src
      on src.identity='animal:'||a.id::text and src.image_path=s.image_path
    where not coalesce(s.retired,false)
      and nullif(s.image_path,'') is not null
      and not ('animal:'||a.id::text=any(p_exclude))
      and (p_search='animal:'||a.id::text or coalesce(s.name,a.name) ilike pattern
        or a.species ilike pattern or coalesce(a.scientific_name,'') ilike pattern)
  ), batch_entries as (
    select * from all_entries order by random() limit p_limit
  )
  select (select count(*) from all_entries),
    coalesce((select jsonb_agg(to_jsonb(batch_entries)) from batch_entries),'[]'::jsonb)
  into total,result;

  return jsonb_build_object('entries',result,'total',total);
end
$$;
revoke all on function public.bf_admin_commons_art_random_replace_batch(text,integer,text[]) from public,anon;
grant execute on function public.bf_admin_commons_art_random_replace_batch(text,integer,text[]) to authenticated;

notify pgrst,'reload schema';
commit;
