begin;

create table public.bf_commons_art_attributions (
  identity text primary key,
  image_path text not null,
  file_title text not null check(length(file_title) between 1 and 300),
  artist text check(artist is null or length(artist)<=1000),
  license_name text not null check(
    license_name in('Public domain','CC0')
    or license_name ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
  ),
  license_url text not null check(license_url ~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/'),
  source_page_url text not null check(source_page_url ~ '^https://commons\.wikimedia\.org/wiki/File:'),
  source_image_url text not null check(source_image_url ~ '^https://upload\.wikimedia\.org/'),
  imported_at timestamptz not null default clock_timestamp()
);
alter table public.bf_commons_art_attributions enable row level security;
revoke all on public.bf_commons_art_attributions from public,anon,authenticated;

create function public.bf_commons_art_cleanup_attribution()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if old.image_path is distinct from new.image_path then
    delete from public.bf_commons_art_attributions
      where identity=new.identity and image_path is distinct from new.image_path;
  end if;
  return new;
end $$;
revoke all on function public.bf_commons_art_cleanup_attribution() from public,anon,authenticated;
create trigger bf_commons_art_cleanup_attribution
  after update of image_path on public.bf_shared_defaults
  for each row execute function public.bf_commons_art_cleanup_attribution();

create function public.bf_admin_commons_art_catalog(
  p_search text default '',
  p_page integer default 0,
  p_missing_only boolean default true
) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb; total bigint; pattern text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if p_page is null or p_page<0 or p_page>100000
     or p_missing_only is null or length(coalesce(p_search,''))>100 then
    raise exception 'Invalid Commons art catalog filter';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with all_entries as (
    select a.id::text id,'animal:'||a.id::text identity,
      coalesce(s.name,a.name) name,a.species,a.scientific_name,a.element,
      coalesce(s.rarity,a.rarity) rarity,coalesce(s.power,a.power) power,
      s.image_path shared_image_path,
      case when src.identity is null then null else jsonb_build_object(
        'file_title',src.file_title,'artist',src.artist,'license_name',src.license_name,
        'license_url',src.license_url,'source_page_url',src.source_page_url,
        'source_image_url',src.source_image_url,'imported_at',src.imported_at
      ) end attribution
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    left join public.bf_commons_art_attributions src on src.identity='animal:'||a.id::text
    where coalesce(s.retired,false)=false
      and (not p_missing_only or nullif(s.image_path,'') is null)
      and (
        p_search='animal:'||a.id::text
        or coalesce(s.name,a.name) ilike pattern
        or a.species ilike pattern
        or coalesce(a.scientific_name,'') ilike pattern
      )
  ), page_entries as (
    select * from all_entries order by name,id limit 40 offset p_page*40
  )
  select (select count(*) from all_entries),
    coalesce((select jsonb_agg(to_jsonb(page_entries)) from page_entries),'[]'::jsonb)
  into total,result;
  return jsonb_build_object('entries',result,'total',total);
end $$;

create function public.bf_admin_commons_art_apply(
  p_identity text,
  p_image_path text,
  p_attribution jsonb
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_license text;
  v_source_page text;
  v_source_image text;
  v_license_url text;
  v_file_title text;
  v_artist text;
  affected integer;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  v_license:=trim(coalesce(p_attribution->>'license_name',''));
  v_source_page:=trim(coalesce(p_attribution->>'source_page_url',''));
  v_source_image:=trim(coalesce(p_attribution->>'source_image_url',''));
  v_license_url:=trim(coalesce(p_attribution->>'license_url',''));
  v_file_title:=trim(coalesce(p_attribution->>'file_title',''));
  v_artist:=nullif(trim(coalesce(p_attribution->>'artist','')),'');

  if p_identity is null or p_identity !~ '^animal:[0-9a-fA-F-]{36}$'
     or length(v_file_title) not between 1 and 300
     or (v_artist is not null and length(v_artist)>1000)
     or not (
       v_license in('Public domain','CC0')
       or v_license ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
     )
     or v_license ~* '(non.?commercial|no.?derivatives|\bNC\b|\bND\b)' then
    raise exception 'Choose an image with a reusable Public Domain, CC0, CC BY or CC BY-SA license.';
  end if;
  if v_source_page !~ '^https://commons\.wikimedia\.org/wiki/File:'
     or v_source_image !~ '^https://upload\.wikimedia\.org/'
     or v_license_url !~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/' then
    raise exception 'The Commons source or license link is invalid.';
  end if;
  if p_image_path is null or p_image_path !~ '^catalog/[A-Za-z0-9._-]+\.(png|jpg|jpeg|webp)$'
     or not exists(
       select 1 from storage.objects where bucket_id='catalog-art' and name=p_image_path
         and lower(metadata->>'mimetype') in('image/png','image/jpeg','image/webp')
         and (metadata->>'size')::bigint between 1 and 8388608
     ) then
    raise exception 'Upload a valid cropped PNG, JPEG or WebP image first.';
  end if;
  if not exists(
    select 1 from public.bf_animal_catalog a
      left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where 'animal:'||a.id::text=p_identity and coalesce(s.retired,false)=false
  ) then raise exception 'This animal is not active in the catalog.'; end if;

  insert into public.bf_shared_defaults(identity,image_path)
    values(p_identity,p_image_path)
    on conflict(identity) do update
      set image_path=excluded.image_path,updated_at=clock_timestamp()
      where public.bf_shared_defaults.image_path is null;
  get diagnostics affected=row_count;
  if affected=0 then
    if exists(select 1 from public.bf_shared_defaults where identity=p_identity and image_path=p_image_path)
       and exists(select 1 from public.bf_commons_art_attributions
         where identity=p_identity and image_path=p_image_path and source_page_url=v_source_page) then
      return jsonb_build_object('ok',true,'identity',p_identity,'image_path',p_image_path,'already_applied',true);
    end if;
    raise exception 'Shared art already exists for this card. Refresh the queue before continuing.';
  end if;

  insert into public.bf_commons_art_attributions(
    identity,image_path,file_title,artist,license_name,license_url,source_page_url,source_image_url
  ) values(p_identity,p_image_path,v_file_title,v_artist,v_license,v_license_url,v_source_page,v_source_image)
  on conflict(identity) do update set image_path=excluded.image_path,file_title=excluded.file_title,
    artist=excluded.artist,license_name=excluded.license_name,license_url=excluded.license_url,
    source_page_url=excluded.source_page_url,source_image_url=excluded.source_image_url,
    imported_at=clock_timestamp();
  return jsonb_build_object('ok',true,'identity',p_identity,'image_path',p_image_path,'already_applied',false);
end $$;

-- Attribution is public so players can find the source/license for shared art.
-- The underlying table remains private; only its required credit fields are exposed.
create function public.bf_commons_art_credits(p_identities text[])
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if coalesce(cardinality(p_identities),0)>40 then raise exception 'Too many art credit lookups'; end if;
  select coalesce(jsonb_object_agg(src.identity,jsonb_build_object(
    'file_title',src.file_title,'artist',src.artist,'license_name',src.license_name,
    'license_url',src.license_url,'source_page_url',src.source_page_url
  )),'{}'::jsonb)
  into result
  from public.bf_commons_art_attributions src
  join public.bf_shared_defaults shared on shared.identity=src.identity and shared.image_path=src.image_path
  where src.identity=any(coalesce(p_identities,'{}'::text[]));
  return result;
end $$;

revoke all on function public.bf_admin_commons_art_catalog(text,integer,boolean) from public,anon;
revoke all on function public.bf_admin_commons_art_apply(text,text,jsonb) from public,anon;
grant execute on function public.bf_admin_commons_art_catalog(text,integer,boolean) to authenticated;
grant execute on function public.bf_admin_commons_art_apply(text,text,jsonb) to authenticated;
revoke all on function public.bf_commons_art_credits(text[]) from public;
grant execute on function public.bf_commons_art_credits(text[]) to anon,authenticated;

notify pgrst,'reload schema';
commit;
