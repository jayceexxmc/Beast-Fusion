\set ON_ERROR_STOP on
do $fixture$
declare
  v_id uuid;
  v_path text;
begin
  select id into v_id
  from public.bf_animal_catalog
  where lower(name)=lower('Blue dragon (sea swallow)')
  limit 1;

  if v_id is null then
    insert into public.bf_animal_catalog(name,element,power,rarity,species,art_seed)
    values('Blue dragon (sea swallow)','Water',1,'common','sea slug',731900)
    returning id into v_id;
  else
    update public.bf_animal_catalog
    set rarity='common',source_url=null
    where id=v_id;
  end if;

  v_path:='test/roguelite-rarity-review-'||v_id::text||'.webp';
  insert into public.bf_shared_defaults(identity,image_path,rarity,retired,exclusive)
  values('animal:'||v_id::text,v_path,null,false,false)
  on conflict(identity) do update
    set image_path=excluded.image_path,rarity=null,retired=false,exclusive=false;

  insert into storage.objects(id,bucket_id,name,metadata,owner_id)
  select gen_random_uuid(),'catalog-art',v_path,'{}'::jsonb,null
  where not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=v_path);
end
$fixture$;
