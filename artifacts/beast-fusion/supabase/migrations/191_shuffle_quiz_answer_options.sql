begin;
set local lock_timeout='5s';
-- Used by both online questions and offline packs. Keep the selected animal,
-- answer UUID and option UUIDs intact; shuffle only their display order.
do $patch$
declare definition text;anchor text;matches integer;
begin
 definition:=pg_get_functiondef('public.bf_animal_quiz_make_question(uuid,boolean)'::regprocedure);
 anchor:='question_id:=gen_random_uuid();';
 matches:=(length(definition)-length(replace(definition,anchor,'')))/length(anchor);
 if matches<>1 or position('jsonb_agg(option_value order by random())' in definition)>0 then
  raise exception 'Expected one unpatched question generator';
 end if;
 execute replace(definition,anchor,
  'select jsonb_agg(option_value order by random()) into opts from jsonb_array_elements(opts) option_value;'||E'\n '||anchor);
end $patch$;
notify pgrst,'reload schema';
commit;
