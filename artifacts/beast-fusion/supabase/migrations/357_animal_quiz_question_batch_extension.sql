begin;

create function public.bf_animal_quiz_offline_extend(
  p_user uuid,
  p_session uuid,
  p_after_count integer
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  s public.bf_animal_quiz_offline_sessions;
  r public.bf_animal_quiz_runs;
  batch_ids uuid[];
  batch_questions jsonb;
  current_count integer;
  now_value timestamptz:=clock_timestamp();
  i integer;
begin
  if p_user is null or p_session is null or p_after_count is null
    or p_after_count<20 or mod(p_after_count,20)<>0 then
    raise exception 'Invalid question batch request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('animal-quiz:'||p_user,0));
  select * into s
  from public.bf_animal_quiz_offline_sessions
  where session_id=p_session and user_id=p_user
  for update;
  if s.session_id is null then raise exception 'Offline quiz session not found';end if;
  if s.completed_at is not null then raise exception 'This quiz run has already ended';end if;
  if s.expires_at<=now_value then raise exception 'The offline quiz session expired';end if;

  select * into r from public.bf_animal_quiz_runs
  where id=s.run_id and user_id=p_user for update;
  if r.id is null or r.status not in('playing','paused','revealing') then
    raise exception 'The prepared quiz run is no longer active';
  end if;
  if r.week_start<>public.bf_ranked_week_start(now_value) then
    raise exception 'This quiz week has ended';
  end if;

  current_count:=cardinality(s.question_ids);
  if p_after_count>current_count then raise exception 'The saved question pack changed';end if;

  if p_after_count=current_count then
    for i in 1..20 loop
      perform public.bf_animal_quiz_make_question(s.run_id,false);
    end loop;
    select array_agg(batch.id order by batch.ordinal) into batch_ids
    from (
      select q.id,q.ordinal
      from public.bf_animal_quiz_questions q
      where q.run_id=s.run_id
        and q.ordinal>p_after_count
        and q.ordinal<=p_after_count+20
      order by q.ordinal
      limit 20
    ) batch;
    if cardinality(batch_ids) is distinct from 20 then
      raise exception 'More animal questions are not available right now';
    end if;
    update public.bf_animal_quiz_questions
    set deadline_at=s.expires_at
    where id=any(batch_ids);
    update public.bf_animal_quiz_offline_sessions
    set question_ids=question_ids||batch_ids
    where session_id=s.session_id;
  else
    select array_agg(batch.id order by batch.ordinal) into batch_ids
    from (
      select q.id,q.ordinal
      from public.bf_animal_quiz_questions q
      where q.run_id=s.run_id
        and q.id=any(s.question_ids)
        and q.ordinal>p_after_count
        and q.ordinal<=p_after_count+20
      order by q.ordinal
      limit 20
    ) batch;
    if cardinality(batch_ids) is distinct from 20 then
      raise exception 'The saved question batch is unavailable';
    end if;
  end if;

  select jsonb_agg(jsonb_build_object(
    'id',q.id,'options',q.options,'art_path',q.art_path,'art_seed',q.art_seed,
    'element',q.element,'species',q.species,'correct_id',q.correct_choice,
    'correct_name',q.correct_name,'deadline_at',s.expires_at
  ) order by q.ordinal)
  into batch_questions
  from public.bf_animal_quiz_questions q
  where q.id=any(batch_ids) and q.run_id=s.run_id;

  return jsonb_build_object('questions',batch_questions,'expires_at',s.expires_at);
end$$;

revoke all on function public.bf_animal_quiz_offline_extend(uuid,uuid,integer)
  from public,anon,authenticated;
grant execute on function public.bf_animal_quiz_offline_extend(uuid,uuid,integer)
  to service_role;

notify pgrst,'reload schema';
commit;
