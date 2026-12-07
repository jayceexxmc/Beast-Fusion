\set ON_ERROR_STOP on
do $fixture$
declare
  v_ability text;
begin
  select id into v_ability
  from public.bf_complex_ability_catalog
  where not fakimal_only and deck_limit is null
  order by id
  limit 1;
  if v_ability is null then raise exception 'Roguelite test ability fixture is missing.'; end if;

  with inserted as (
    insert into public.bf_animal_catalog(
      name,element,power,rarity,species,art_seed,complex_ability_id
    )
    select
      'Roguelite deck-limit art fixture '||draw_number||' '||left(gen_random_uuid()::text,8),
      (array['Air','Water','Earth'])[((draw_number-1)%3)+1],
      1+((draw_number-1)%10),
      (array['common','uncommon','rare','epic','legendary','mythical'])[((draw_number-1)%6)+1],
      'test animal',
      639000+draw_number,
      v_ability
    from generate_series(1,64) draw_number
    returning id
  )
  insert into public.bf_shared_defaults(identity,image_path,retired,exclusive)
  select 'animal:'||id::text,'test/roguelite-deck-limit-'||id::text||'.webp',false,false
  from inserted;

  insert into storage.objects(id,bucket_id,name,metadata,owner_id)
  select gen_random_uuid(),'catalog-art',sd.image_path,'{}'::jsonb,null
  from public.bf_shared_defaults sd
  where sd.image_path like 'test/roguelite-deck-limit-%.webp';
end
$fixture$;
