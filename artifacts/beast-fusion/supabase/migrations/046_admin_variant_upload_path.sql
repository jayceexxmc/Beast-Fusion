begin;
-- The shared uploader uses catalog/{uuid}.{ext}. Accept that existing admin
-- upload convention, plus legacy account folders, without removing ownership,
-- admin authorization, bucket, MIME or size validation.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('public.bf_admin_variant(text,jsonb)'::regprocedure);
 if position('and (storage.foldername(name))[1]=auth.uid()::text and owner_id=auth.uid()::text' in definition)=0 then
  raise exception 'Unexpected variant upload validation; refusing to weaken it';
 end if;
 definition:=replace(definition,
  'and (storage.foldername(name))[1]=auth.uid()::text and owner_id=auth.uid()::text',
  'and (storage.foldername(name))[1] in (''catalog'',auth.uid()::text) and owner_id=auth.uid()::text');
 definition:=replace(definition,'Upload approved art to the admin catalog bucket first',
  'Upload a valid PNG, JPEG, or WebP up to 8 MB to the catalog art bucket using your admin account first');
 execute definition;
end $$;
commit;
