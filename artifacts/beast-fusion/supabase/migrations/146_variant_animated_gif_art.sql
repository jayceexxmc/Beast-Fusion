-- Allow GIF artwork through the variant-specific admin path only.
-- Shared animal, fusion, background, crate, and other art RPCs retain their
-- existing PNG/JPEG/WebP checks.
begin;

do $$
declare
  definition text;
  mime_anchor text := 'and metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'')';
  mime_replacement text := 'and metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'',''image/gif'')';
begin
  if not exists(select 1 from storage.buckets where id='catalog-art') then
    raise exception 'catalog-art storage bucket is missing';
  end if;
  if to_regprocedure('public.bf_admin_variant_before_market_exclusive(text,jsonb)') is null then
    raise exception 'The expected variant validation function is missing; verify the variant migration chain before applying this migration';
  end if;

  definition := pg_get_functiondef('public.bf_admin_variant_before_market_exclusive(text,jsonb)'::regprocedure);
  if position(mime_anchor in definition) = 0 then
    raise exception 'Variant image validation changed; inspect the live bf_admin_variant implementation before applying this migration';
  end if;
  definition := replace(definition, mime_anchor, mime_replacement);
  definition := replace(
    definition,
    'Upload a valid PNG, JPEG, or WebP up to 8 MB to catalog art first',
    'Upload a valid PNG, JPEG, WebP, or GIF up to 8 MB to catalog art first'
  );
  execute definition;
end
$$;

update storage.buckets
set allowed_mime_types=array['image/png','image/jpeg','image/webp','image/gif']
where id='catalog-art';

notify pgrst,'reload schema';
commit;
