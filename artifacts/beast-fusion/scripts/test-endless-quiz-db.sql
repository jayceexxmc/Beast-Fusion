begin;
do $test$
declare
 uid uuid:='f1980000-0000-4000-8000-000000000001';
 pack jsonb;summary jsonb;bad jsonb;result jsonb;replayed jsonb;
 request uuid:=gen_random_uuid();old_xp integer;new_xp integer;legacy jsonb;
begin
 insert into auth.users(id,email,raw_user_meta_data)values(uid,'endless-quiz@example.test','{"username":"endless_quiz_qa"}');
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 pack:=public.bf_animal_quiz_offline_prepare(uid);
 summary:=jsonb_build_object('version',2,'answered_count',201,'wrong_answers',jsonb_build_array(
  jsonb_build_object('turn',5,'question_id',pack->'questions'->4->>'id','choice_id',null),
  jsonb_build_object('turn',70,'question_id',pack->'questions'->9->>'id','choice_id',null),
  jsonb_build_object('turn',201,'question_id',pack->'questions'->0->>'id','choice_id',null)));
 bad:=jsonb_set(summary,'{answered_count}','202');
 begin
  perform public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,request,bad);
  raise exception using errcode='XX000',message='Answers after the third mistake were accepted';
 exception when raise_exception then null;end;
 bad:=jsonb_set(summary,'{wrong_answers,0,question_id}',to_jsonb(gen_random_uuid()::text));
 begin
  perform public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,request,bad);
  raise exception using errcode='XX000',message='An unprepared question was accepted';
 exception when raise_exception then null;end;
 bad:=jsonb_set(summary,'{wrong_answers,0,choice_id}',pack->'questions'->4->'correct_id');
 begin
  perform public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,request,bad);
  raise exception using errcode='XX000',message='A correct choice was accepted as a mistake';
 exception when raise_exception then null;end;
 select total_xp into old_xp from public.profiles where id=uid;
 result:=public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,request,summary);
 if(result->>'score')::integer<>198 or(result->>'wrong_answers')::integer<>3 or result->>'end_reason'<>'three_strikes'
 then raise exception 'Long run scored incorrectly: %',result;end if;
 select total_xp into new_xp from public.profiles where id=uid;
 if new_xp-old_xp<>586 then raise exception 'Incorrect XP: expected 586, got %',new_xp-old_xp;end if;
 replayed:=public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,request,summary);
 if replayed<>result or(select total_xp from public.profiles where id=uid)<>new_xp then raise exception 'Completion replay changed rewards';end if;
 begin
  perform public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,gen_random_uuid(),summary);
  raise exception using errcode='XX000',message='A second completion request was accepted';
 exception when raise_exception then null;end;
 raise notice 'PASS: 201 turns, prepared-question validation, three-strike enforcement, 586 XP including bonuses, exactly-once replay.';
 pack:=public.bf_animal_quiz_offline_prepare(uid);
 select jsonb_agg(jsonb_build_object('question_id',q->>'id','choice_id',q->>'correct_id') order by n)
 into legacy from jsonb_array_elements(pack->'questions') with ordinality t(q,n) where n<=2;
 result:=public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,gen_random_uuid(),legacy);
 if(result->>'score')::integer<>2 then raise exception 'Legacy queued result failed: %',result;end if;
 raise notice 'PASS: legacy array completion remains compatible.';
 pack:=public.bf_animal_quiz_offline_prepare(uid);
 summary:='{"version":2,"answered_count":83,"wrong_answers":[]}';
 result:=public.bf_animal_quiz_offline_complete(uid,(pack->>'offline_session_id')::uuid,gen_random_uuid(),summary);
 if(result->>'score')::integer<>83 or result->>'end_reason'<>'offline_complete' then raise exception 'Voluntary end of long run failed';end if;
 raise notice 'PASS: player can end an 83-answer run normally.';
end $test$;
rollback;
