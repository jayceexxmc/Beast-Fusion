begin;
set local lock_timeout='5s';

do $animal_quiz_scientific_labels$
declare
  definition text;
  old_source_filter text;
  new_source_filter text;
begin
  definition:=pg_get_functiondef('public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure);
  old_source_filter:=$old$
   where not exists(
     select 1 from public.bf_custom_public_card_details custom
     where custom.catalog_id=c.id
   )
    and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
     or nullif(trim(s.image_path),'') is not null)
$old$;
  new_source_filter:=$new$
   where not exists(
     select 1 from public.bf_custom_public_card_details custom
     where custom.catalog_id=c.id
   )
    and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
     or nullif(trim(s.image_path),'') is not null)
    and (
      nullif(trim(c.scientific_name),'') is null
      or lower(trim(coalesce(nullif(trim(s.name),''),c.name))) <> lower(trim(c.scientific_name))
    )
$new$;

  if position('lower(trim(coalesce(nullif(trim(s.name)' in definition)=0 then
    if position(old_source_filter in definition)=0 then
      raise exception 'Could not locate the Animal Art Quiz source filter; inspect bf_animal_quiz_make_question';
    end if;
    definition:=replace(definition,old_source_filter,new_source_filter);
  end if;
  execute definition;
end
$animal_quiz_scientific_labels$;

notify pgrst,'reload schema';
commit;
