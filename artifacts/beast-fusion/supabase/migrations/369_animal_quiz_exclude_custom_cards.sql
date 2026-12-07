begin;

do $animal_quiz_custom_cards$
declare
  definition text;
  old_source_filter text;
  new_source_filter text;
begin
  definition:=pg_get_functiondef('public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure);
  old_source_filter:=$old$
   where (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
    or nullif(trim(s.image_path),'') is not null)
$old$;
  new_source_filter:=$new$
   where not exists(
     select 1 from public.bf_custom_public_card_details custom
     where custom.catalog_id=c.id
   )
    and (not coalesce((select art_only from public.bf_catalog_presentation where singleton),false)
     or nullif(trim(s.image_path),'') is not null)
$new$;

  if position(old_source_filter in definition)>0 then
    definition:=replace(definition,old_source_filter,new_source_filter);
  elsif position('from public.bf_custom_public_card_details custom' in definition)=0 then
    raise exception 'Could not locate the Animal Art Quiz source filter; inspect bf_animal_quiz_make_question';
  end if;
  execute definition;
end
$animal_quiz_custom_cards$;

notify pgrst,'reload schema';
commit;
