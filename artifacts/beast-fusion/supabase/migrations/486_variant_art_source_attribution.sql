begin;
set local lock_timeout='5s';

create or replace function public.bf_variant_art_clear_attribution()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
begin
  if new.image_path is distinct from old.image_path then
    delete from public.bf_commons_art_attributions
    where identity='variant:'||old.id::text
      and image_path is distinct from new.image_path;
  end if;
  return new;
end
$$;
revoke all on function public.bf_variant_art_clear_attribution() from public,anon,authenticated;

drop trigger if exists bf_variant_art_clear_attribution on public.bf_card_variants;
create trigger bf_variant_art_clear_attribution
  after update of image_path on public.bf_card_variants
  for each row execute function public.bf_variant_art_clear_attribution();

create or replace function public.bf_admin_variant_art_apply(
  p_variant_id uuid,
  p_image_path text,
  p_attribution jsonb
) returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare result jsonb; identity_value text;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required';end if;
  if p_variant_id is null or nullif(p_image_path,'') is null
     or p_attribution is null or jsonb_typeof(p_attribution)<>'object' then
    raise exception 'Choose a variant image and its source details';
  end if;
  if coalesce(p_attribution->>'source_provider','') not in('wikimedia_commons','inaturalist','pixabay')
     or nullif(btrim(p_attribution->>'file_title'),'') is null
     or nullif(btrim(p_attribution->>'license_name'),'') is null
     or nullif(btrim(p_attribution->>'license_url'),'') is null
     or nullif(btrim(p_attribution->>'source_page_url'),'') is null
     or nullif(btrim(p_attribution->>'source_image_url'),'') is null then
    raise exception 'The selected image is missing required source attribution';
  end if;

  result:=public.bf_admin_variant('update',jsonb_build_object('id',p_variant_id,'image_path',p_image_path));
  identity_value:='variant:'||p_variant_id::text;
  insert into public.bf_commons_art_attributions(
    identity,image_path,file_title,artist,license_name,license_url,
    source_page_url,source_image_url,imported_at,source_provider
  ) values(
    identity_value,p_image_path,btrim(p_attribution->>'file_title'),
    nullif(btrim(p_attribution->>'artist'),''),btrim(p_attribution->>'license_name'),
    btrim(p_attribution->>'license_url'),btrim(p_attribution->>'source_page_url'),
    btrim(p_attribution->>'source_image_url'),clock_timestamp(),
    p_attribution->>'source_provider'
  )
  on conflict(identity) do update set
    image_path=excluded.image_path,
    file_title=excluded.file_title,
    artist=excluded.artist,
    license_name=excluded.license_name,
    license_url=excluded.license_url,
    source_page_url=excluded.source_page_url,
    source_image_url=excluded.source_image_url,
    imported_at=excluded.imported_at,
    source_provider=excluded.source_provider;
  return result;
end
$$;
revoke all on function public.bf_admin_variant_art_apply(uuid,text,jsonb) from public,anon;
grant execute on function public.bf_admin_variant_art_apply(uuid,text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
