begin;

alter table public.bf_animal_quiz_runs
 add column if not exists correct_streak integer not null default 0;

do $constraint$
begin
 if not exists(
  select 1 from pg_constraint
  where conrelid='public.bf_animal_quiz_runs'::regclass
   and conname='bf_animal_quiz_runs_correct_streak_check'
 ) then
  alter table public.bf_animal_quiz_runs
   add constraint bf_animal_quiz_runs_correct_streak_check
   check(correct_streak between 0 and 6);
 end if;
end $constraint$;

do $answer$
declare definition text;old_text text;new_text text;
begin
 definition:=pg_get_functiondef('public.bf_animal_quiz_answer(uuid,uuid,uuid)'::regprocedure);
 old_text:='old_level integer;new_level integer;new_total integer;receipt_value jsonb;reward_amount integer;milestone_bonus integer;';
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz answer declarations';end if;
 definition:=replace(definition,old_text,old_text||'next_streak integer;next_misses integer;');

 old_text:='receipt_value:=jsonb_build_object(''account_xp'',0,''coins'',0,''level_before'',null,''level_after'',null,';
 new_text:='next_streak:=case when correct_value then r.correct_streak+1 else 0 end;'||E'\n'||
  ' if next_streak>=7 then next_streak:=0;end if;'||E'\n'||
  ' next_misses:=case when not correct_value then least(r.wrong_answers+1,3)'||E'\n'||
  '  when r.correct_streak>=6 then greatest(r.wrong_answers-1,0) else r.wrong_answers end;'||E'\n '||old_text;
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz answer receipt';end if;
 definition:=replace(definition,old_text,new_text);

 old_text:='wrong_answers=wrong_answers+case when correct_value then 0 else 1 end,';
 new_text:='wrong_answers=next_misses,correct_streak=next_streak,';
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz miss counter';end if;
 definition:=replace(definition,old_text,new_text);

 old_text:='status=case when not correct_value and wrong_answers+1>=3 then ''ended'' else ''revealing'' end,';
 new_text:='status=case when not correct_value and next_misses>=3 then ''ended'' else ''revealing'' end,';
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz end condition';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='end_reason=case when not correct_value and wrong_answers+1>=3 then ''three_strikes'' else null end,';
 new_text:='end_reason=case when not correct_value and next_misses>=3 then ''three_strikes'' else null end,';
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz end reason';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='ended_at=case when not correct_value and wrong_answers+1>=3 then now_value else null end';
 new_text:='ended_at=case when not correct_value and next_misses>=3 then now_value else null end';
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz end timestamp';end if;
 definition:=replace(definition,old_text,new_text);
 execute definition;
end $answer$;

do $timeout$
declare definition text;old_text text;new_text text;
begin
 definition:=pg_get_functiondef('public.bf_animal_quiz_state(uuid)'::regprocedure);
 old_text:='wrong_answers=wrong_answers+1,';
 new_text:='wrong_answers=least(wrong_answers+1,3),'||E'\n    correct_streak=0,';
 if position(old_text in definition)=0 then raise exception 'Could not locate the Animal Art Quiz timeout miss counter';end if;
 definition:=replace(definition,old_text,new_text);
 execute definition;
end $timeout$;

do $offline$
declare definition text;old_text text;new_text text;
begin
 definition:=pg_get_functiondef('public.bf_animal_quiz_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);

 old_text:='answer_count integer;wrong_count integer;score_value integer;reward integer;pool_size integer;';
 new_text:='answer_count integer;wrong_count integer;raw_wrong_count integer;score_value integer;reward integer;pool_size integer;correct_streak_value integer:=0;';
 if position(old_text in definition)=0 then raise exception 'Could not locate offline quiz completion declarations';end if;
 definition:=replace(definition,old_text,new_text);

 old_text:=$old$wrongs:=p_answers->'wrong_answers';wrong_count:=jsonb_array_length(wrongs);
 if wrong_count>3 or wrong_count>answer_count then raise exception 'Invalid saved mistake count';end if;$old$;
 new_text:=$new$wrongs:=p_answers->'wrong_answers';raw_wrong_count:=jsonb_array_length(wrongs);
 if raw_wrong_count>answer_count then raise exception 'Invalid saved mistake count';end if;
 wrong_count:=0;$new$;
 if position(old_text in definition)=0 then raise exception 'Could not locate offline quiz mistake validation';end if;
 definition:=replace(definition,old_text,new_text);

 old_text:=$old$if wrong_count=3 and previous_turn<>answer_count then raise exception 'The offline run ended after three wrong answers';end if;
 score_value:=answer_count-wrong_count;$old$;
 new_text:=$new$for event_turn in 1..answer_count loop
  if exists(select 1 from jsonb_array_elements(wrongs) as mistake(value)
   where (mistake.value->>'turn')::integer=event_turn) then
   wrong_count:=least(wrong_count+1,3);
   correct_streak_value:=0;
  else
   correct_streak_value:=correct_streak_value+1;
   if correct_streak_value>=7 then
    wrong_count:=greatest(wrong_count-1,0);
    correct_streak_value:=0;
   end if;
  end if;
  if wrong_count>=3 and event_turn<answer_count then
   raise exception 'The offline run ended after three wrong answers';
  end if;
 end loop;
 score_value:=answer_count-raw_wrong_count;$new$;
 if position(old_text in definition)=0 then raise exception 'Could not locate offline quiz result settlement';end if;
 definition:=replace(definition,old_text,new_text);

 old_text:='status=''ended'',score=score_value,wrong_answers=wrong_count,';
 new_text:='status=''ended'',score=score_value,wrong_answers=wrong_count,correct_streak=correct_streak_value,';
 if position(old_text in definition)=0 then raise exception 'Could not locate offline quiz run update';end if;
 definition:=replace(definition,old_text,new_text);
 execute definition;
end $offline$;

notify pgrst,'reload schema';
commit;
