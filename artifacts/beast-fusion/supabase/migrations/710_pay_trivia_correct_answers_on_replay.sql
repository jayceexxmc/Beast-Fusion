begin;

do $patch$
declare
 definition text;
 anchor text;
 replacement text;
 match_count integer;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);

 anchor:='score=score+case when correct_value and new_answer then 1 else 0 end,';
 replacement:='score=score+case when correct_value then 1 else 0 end,';
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia score update';end if;
 definition:=replace(definition,anchor,replacement);

 anchor:='if correct_value and new_answer then';
 match_count:=(length(definition)-length(replace(definition,anchor,'')))/length(anchor);
 if match_count<>2 then raise exception 'Unexpected Bible Trivia replay payout guards: %',match_count;end if;
 definition:=replace(definition,anchor,'if correct_value then');
 execute definition;
end $patch$;

do $patch$
declare
 definition text;
 anchor text;
 replacement text;
 match_count integer;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);

 anchor:='if is_correct_value and new_answer then';
 match_count:=(length(definition)-length(replace(definition,anchor,'')))/length(anchor);
 if match_count<>2 then raise exception 'Unexpected offline Bible Trivia replay payout guards: %',match_count;end if;
 replacement:='if is_correct_value then';
 definition:=replace(definition,anchor,replacement);
 execute definition;
end $patch$;

notify pgrst,'reload schema';
commit;
