begin;

alter table public.bf_commons_art_attributions
  add column source_provider text not null default 'wikimedia_commons';

alter table public.bf_commons_art_attributions
  drop constraint if exists bf_commons_art_attributions_source_provider_check,
  drop constraint if exists bf_commons_art_attributions_source_page_url_check,
  drop constraint if exists bf_commons_art_attributions_source_image_url_check,
  drop constraint if exists bf_commons_art_attributions_license_url_check,
  drop constraint if exists bf_commons_art_attributions_license_name_check;

alter table public.bf_commons_art_attributions
  add constraint bf_commons_art_attributions_source_provider_check
    check (source_provider in ('wikimedia_commons','inaturalist')),
  add constraint bf_commons_art_attributions_source_page_url_check
    check (
      (source_provider='wikimedia_commons' and source_page_url ~ '^https://commons\.wikimedia\.org/wiki/File:')
      or
      (source_provider='inaturalist' and source_page_url ~ '^https://www\.inaturalist\.org/observations/[0-9]+$')
    ),
  add constraint bf_commons_art_attributions_source_image_url_check
    check (
      (source_provider='wikimedia_commons' and source_image_url ~ '^https://upload\.wikimedia\.org/')
      or
      (source_provider='inaturalist' and source_image_url ~* '^https://inaturalist-open-data\.s3\.amazonaws\.com/photos/[0-9]+/large\.(jpg|jpeg|png|webp)$')
    ),
  add constraint bf_commons_art_attributions_license_url_check
    check (
      license_url ~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/'
      or license_url ~ '^https://help\.inaturalist\.org/'
    ),
  add constraint bf_commons_art_attributions_license_name_check
    check (
      license_name in (
        'Public domain','CC0',
        'CC BY (see source page for version)',
        'CC BY-SA (see source page for version)'
      )
      or license_name ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
    );

create or replace function public.bf_admin_commons_art_catalog(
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
    raise exception 'Invalid art catalog filter';
  end if;
  pattern:='%'||replace(replace(coalesce(p_search,''),'%',''),'_','')||'%';
  with all_entries as (
    select a.id::text id,'animal:'||a.id::text identity,
      coalesce(s.name,a.name) name,a.species,a.scientific_name,a.element,
      coalesce(s.rarity,a.rarity) rarity,coalesce(s.power,a.power) power,
      s.image_path shared_image_path,
      case when src.identity is null then null else jsonb_build_object(
        'source_provider',src.source_provider,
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

create or replace function public.bf_admin_commons_art_apply(
  p_identity text,
  p_image_path text,
  p_attribution jsonb
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_provider text;
  v_license text;
  v_source_page text;
  v_source_image text;
  v_license_url text;
  v_file_title text;
  v_artist text;
  affected integer;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  v_provider:=trim(coalesce(p_attribution->>'source_provider','wikimedia_commons'));
  v_license:=trim(coalesce(p_attribution->>'license_name',''));
  v_source_page:=trim(coalesce(p_attribution->>'source_page_url',''));
  v_source_image:=trim(coalesce(p_attribution->>'source_image_url',''));
  v_license_url:=trim(coalesce(p_attribution->>'license_url',''));
  v_file_title:=trim(coalesce(p_attribution->>'file_title',''));
  v_artist:=nullif(trim(coalesce(p_attribution->>'artist','')),'');

  if p_identity is null or p_identity !~ '^animal:[0-9a-fA-F-]{36}$'
     or length(v_file_title) not between 1 and 300
     or (v_artist is not null and length(v_artist)>1000)
     or v_provider not in ('wikimedia_commons','inaturalist')
     or not (
       v_license in(
         'Public domain','CC0',
         'CC BY (see source page for version)',
         'CC BY-SA (see source page for version)'
       )
       or v_license ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
     )
     or v_license ~* '(non.?commercial|no.?derivatives|\bNC\b|\bND\b)' then
    raise exception 'Choose a photo with a reusable Public Domain, CC0, CC BY or CC BY-SA license.';
  end if;
  if (v_provider='wikimedia_commons' and (
        v_source_page !~ '^https://commons\.wikimedia\.org/wiki/File:'
        or v_source_image !~ '^https://upload\.wikimedia\.org/'
        or v_license_url !~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/'
      ))
     or (v_provider='inaturalist' and (
        v_source_page !~ '^https://www\.inaturalist\.org/observations/[0-9]+$'
        or v_source_image !~* '^https://inaturalist-open-data\.s3\.amazonaws\.com/photos/[0-9]+/large\.(jpg|jpeg|png|webp)$'
        or (
          v_license not in ('CC0')
          and v_license_url !~ '^https://help\.inaturalist\.org/'
        )
        or (v_license='CC0' and v_license_url !~ '^https://creativecommons\.org/publicdomain/zero/1\.0/')
        or (v_license<>'CC0' and v_artist is null)
      )) then
    raise exception 'The selected source, photo URL, license, or credit is invalid.';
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
         where identity=p_identity and image_path=p_image_path
           and source_page_url=v_source_page and source_provider=v_provider) then
      return jsonb_build_object('ok',true,'identity',p_identity,'image_path',p_image_path,'already_applied',true);
    end if;
    raise exception 'Shared art already exists for this card. Refresh the queue before continuing.';
  end if;

  insert into public.bf_commons_art_attributions(
    identity,image_path,source_provider,file_title,artist,license_name,license_url,source_page_url,source_image_url
  ) values(p_identity,p_image_path,v_provider,v_file_title,v_artist,v_license,v_license_url,v_source_page,v_source_image)
  on conflict(identity) do update set image_path=excluded.image_path,source_provider=excluded.source_provider,
    file_title=excluded.file_title,artist=excluded.artist,license_name=excluded.license_name,
    license_url=excluded.license_url,source_page_url=excluded.source_page_url,
    source_image_url=excluded.source_image_url,imported_at=clock_timestamp();
  return jsonb_build_object('ok',true,'identity',p_identity,'image_path',p_image_path,'already_applied',false);
end $$;

create or replace function public.bf_commons_art_credits(p_identities text[])
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if coalesce(cardinality(p_identities),0)>40 then raise exception 'Too many art credit lookups'; end if;
  select coalesce(jsonb_object_agg(src.identity,jsonb_build_object(
    'source_provider',src.source_provider,
    'file_title',src.file_title,'artist',src.artist,'license_name',src.license_name,
    'license_url',src.license_url,'source_page_url',src.source_page_url
  )),'{}'::jsonb)
  into result
  from public.bf_commons_art_attributions src
  join public.bf_shared_defaults shared on shared.identity=src.identity and shared.image_path=src.image_path
  where src.identity=any(coalesce(p_identities,'{}'::text[]));
  return result;
end $$;

notify pgrst,'reload schema';
commit;
