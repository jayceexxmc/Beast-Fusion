begin;

do $test$
declare
  v_admin_definition text:=pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_appearance_definition text:=pg_get_functiondef('public.bf_complex_match_visible_appearances(uuid,uuid,uuid[])'::regprocedure);
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_fakimal_catalog'
      and column_name='still_image_path'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='bf_fakimal_catalog'
      and column_name='animated_image_path'
  ) then
    raise exception 'Fakimal catalog must retain independent still and animated art paths';
  end if;

  if position('f.still_image_path, f.animated_image_path' in v_admin_definition)=0
    or position('v_still_image_path' in v_admin_definition)=0
    or position('v_animated_image_path' in v_admin_definition)=0
    or position('image/webp' in v_admin_definition)=0
    or position('image/gif' in v_admin_definition)=0
    or position('video/mp4' in v_admin_definition)=0
    or position('catalog-art' in v_admin_definition)=0 then
    raise exception 'Admin Fakimal management must list and validate both still and animated art independently';
  end if;

  if position('fakimal_still_art_path' in v_appearance_definition)=0
    or position('fakimal_animated_art_path' in v_appearance_definition)=0
    or position('bf_fakimal_catalog fakimal' in v_appearance_definition)=0
    or position('variant.id is null and fakimal.still_image_path' in v_appearance_definition)=0 then
    raise exception 'Complex Mode must return both Fakimal art versions without overriding equipped variants';
  end if;
end
$test$;

rollback;
