begin;

alter table public.bf_commons_art_attributions
  drop constraint if exists bf_commons_art_attributions_source_provider_check,
  drop constraint if exists bf_commons_art_attributions_source_page_url_check,
  drop constraint if exists bf_commons_art_attributions_source_image_url_check,
  drop constraint if exists bf_commons_art_attributions_license_url_check,
  drop constraint if exists bf_commons_art_attributions_license_name_check;

alter table public.bf_commons_art_attributions
  add constraint bf_commons_art_attributions_source_provider_check
    check (source_provider in ('wikimedia_commons','inaturalist','pixabay')),
  add constraint bf_commons_art_attributions_source_page_url_check
    check (
      (source_provider='wikimedia_commons' and source_page_url ~ '^https://commons\.wikimedia\.org/wiki/File:')
      or (source_provider='inaturalist' and source_page_url ~ '^https://www\.inaturalist\.org/observations/[0-9]+$')
      or (source_provider='pixabay' and source_page_url ~ '^https://pixabay\.com/(photos|en)/')
    ),
  add constraint bf_commons_art_attributions_source_image_url_check
    check (
      (source_provider='wikimedia_commons' and source_image_url ~ '^https://upload\.wikimedia\.org/')
      or (source_provider='inaturalist' and source_image_url ~* '^https://inaturalist-open-data\.s3\.amazonaws\.com/photos/[0-9]+/large\.(jpg|jpeg|png|webp)$')
      or (source_provider='pixabay' and source_image_url ~ '^https://pixabay\.com/get/')
    ),
  add constraint bf_commons_art_attributions_license_url_check
    check (
      license_url ~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/'
      or license_url ~ '^https://help\.inaturalist\.org/'
      or license_url = 'https://pixabay.com/service/terms/'
    ),
  add constraint bf_commons_art_attributions_license_name_check
    check (
      license_name in (
        'Public domain','CC0',
        'CC BY (see source page for version)',
        'CC BY-SA (see source page for version)',
        'Pixabay Content License'
      )
      or license_name ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
    );

create table public.bf_pixabay_art_search_cache (
  cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$'),
  page integer not null check (page between 1 and 50),
  response jsonb not null check (jsonb_typeof(response)='object'),
  cached_at timestamptz not null default clock_timestamp(),
  primary key(cache_key,page)
);
alter table public.bf_pixabay_art_search_cache enable row level security;
revoke all on public.bf_pixabay_art_search_cache from public,anon,authenticated;
grant select,insert,update,delete on public.bf_pixabay_art_search_cache to service_role;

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
     or v_provider not in ('wikimedia_commons','inaturalist','pixabay')
     or not (
       (v_provider='pixabay' and v_license='Pixabay Content License')
       or (
         v_provider<>'pixabay'
         and (
           v_license in(
             'Public domain','CC0',
             'CC BY (see source page for version)',
             'CC BY-SA (see source page for version)'
           )
           or v_license ~ '^CC BY(-SA)? [0-9]+(\.[0-9]+)?$'
         )
       )
     )
     or v_license ~* '(non.?commercial|no.?derivatives|\bNC\b|\bND\b)' then
    raise exception 'Choose an eligible photo under the source license.';
  end if;
  if (v_provider='wikimedia_commons' and (
        v_source_page !~ '^https://commons\.wikimedia\.org/wiki/File:'
        or v_source_image !~ '^https://upload\.wikimedia\.org/'
        or v_license_url !~ '^https://(creativecommons\.org|commons\.wikimedia\.org|en\.wikipedia\.org)/'
      ))
     or (v_provider='inaturalist' and (
        v_source_page !~ '^https://www\.inaturalist\.org/observations/[0-9]+$'
        or v_source_image !~* '^https://inaturalist-open-data\.s3\.amazonaws\.com/photos/[0-9]+/large\.(jpg|jpeg|png|webp)$'
        or (v_license not in ('CC0') and v_license_url !~ '^https://help\.inaturalist\.org/')
        or (v_license='CC0' and v_license_url !~ '^https://creativecommons\.org/publicdomain/zero/1\.0/')
        or (v_license<>'CC0' and v_artist is null)
      ))
     or (v_provider='pixabay' and (
        v_source_page !~ '^https://pixabay\.com/(photos|en)/'
        or v_source_image !~ '^https://pixabay\.com/get/'
        or v_license_url<>'https://pixabay.com/service/terms/'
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

notify pgrst,'reload schema';
commit;
