begin;
set local lock_timeout='5s';

do $patch$
declare
  definition text;
  old_declarations text:='answered integer;';
  new_declarations text:='answered integer;previous_run public.bf_bible_trivia_runs;carry_score integer:=0;carry_misses integer:=0;carry_streak integer:=0;carry_best_at timestamptz;';
  old_insert text:=$old$insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status)
 values(p_user,p_set_id,week_value,'playing') returning id into run_value;$old$;
  new_insert text:=$new$select * into previous_run from public.bf_bible_trivia_runs
  where user_id=p_user and week_start=week_value and status='ended'
  order by started_at desc,id desc limit 1 for update;
 if previous_run.end_reason='set_complete' and previous_run.wrong_answers<3 then
  carry_score:=previous_run.score;carry_misses:=previous_run.wrong_answers;
  carry_streak:=previous_run.correct_streak;carry_best_at:=previous_run.best_at;
 end if;
 insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,score,wrong_answers,correct_streak,best_at)
 values(p_user,p_set_id,week_value,'playing',carry_score,carry_misses,carry_streak,carry_best_at)
 returning id into run_value;$new$;
begin
  definition:=pg_get_functiondef('public.bf_bible_trivia_start(uuid,text,jsonb)'::regprocedure);
  if position(old_declarations in definition)=0 or position(old_insert in definition)=0 then
    raise exception 'Unexpected Bible Trivia start function; refusing to patch';
  end if;
  definition:=replace(definition,old_declarations,new_declarations);
  definition:=replace(definition,old_insert,new_insert);
  execute definition;
end
$patch$;

do $patch$
declare
  definition text;
  old_declarations text:='answered integer;';
  new_declarations text:='answered integer;previous_run public.bf_bible_trivia_runs;carry_score integer:=0;carry_misses integer:=0;carry_streak integer:=0;carry_best_at timestamptz;';
  old_insert text:=$old$insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,offline_session_id)
 values(p_user,p_set_id,week_value,'playing',session_value) returning id into run_value;$old$;
  new_insert text:=$new$select * into previous_run from public.bf_bible_trivia_runs
  where user_id=p_user and week_start=week_value and status='ended'
  order by started_at desc,id desc limit 1 for update;
 if previous_run.end_reason='set_complete' and previous_run.wrong_answers<3 then
  carry_score:=previous_run.score;carry_misses:=previous_run.wrong_answers;
  carry_streak:=previous_run.correct_streak;carry_best_at:=previous_run.best_at;
 end if;
 insert into public.bf_bible_trivia_runs(user_id,set_id,week_start,status,offline_session_id,score,wrong_answers,correct_streak,best_at)
 values(p_user,p_set_id,week_value,'playing',session_value,carry_score,carry_misses,carry_streak,carry_best_at)
 returning id into run_value;$new$;
begin
  definition:=pg_get_functiondef('public.bf_bible_trivia_offline_prepare(uuid,text,jsonb)'::regprocedure);
  if position(old_declarations in definition)=0 or position(old_insert in definition)=0 then
    raise exception 'Unexpected Bible Trivia offline-prepare function; refusing to patch';
  end if;
  definition:=replace(definition,old_declarations,new_declarations);
  definition:=replace(definition,old_insert,new_insert);
  execute definition;
end
$patch$;

do $patch$
declare
  definition text;
  anchor text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);

  anchor:=$old$if r.id is null or r.status not in('playing','paused','revealing') then raise exception 'The prepared Bible Trivia run is no longer active';end if;$old$;
  replacement:=anchor||E'\n streak_value:=r.correct_streak;misses_value:=r.wrong_answers;';
  if position(anchor in definition)=0 then raise exception 'Unexpected offline run validation; refusing to patch';end if;
  definition:=replace(definition,anchor,replacement);

  anchor:='reward:=score_value*2+(score_value/10)*10;';
  replacement:='reward:=score_value*2+(((r.score+score_value)/10)-(r.score/10))*10;';
  if position(anchor in definition)=0 then raise exception 'Unexpected offline reward calculation; refusing to patch';end if;
  definition:=replace(definition,anchor,replacement);

  anchor:=$old$'milestone_bonus',(score_value/10)*10)$old$;
  replacement:=$new$'milestone_bonus',(((r.score+score_value)/10)-(r.score/10))*10)$new$;
  if position(anchor in definition)=0 then raise exception 'Unexpected offline reward receipt; refusing to patch';end if;
  definition:=replace(definition,anchor,replacement);

  anchor:='set score=score_value,wrong_answers=misses_value,correct_streak=streak_value,';
  replacement:='set score=r.score+score_value,wrong_answers=misses_value,correct_streak=streak_value,';
  if position(anchor in definition)=0 then raise exception 'Unexpected offline run score update; refusing to patch';end if;
  definition:=replace(definition,anchor,replacement);

  anchor:='best_at=case when score_value>0 then now_value else null end';
  replacement:='best_at=case when score_value>0 then now_value else best_at end';
  if position(anchor in definition)=0 then raise exception 'Unexpected offline best-score timestamp; refusing to patch';end if;
  definition:=replace(definition,anchor,replacement);

  anchor:=$old$values('bibletrivia',week_value,p_user,score_value,0,now_value)$old$;
  replacement:=$new$values('bibletrivia',week_value,p_user,r.score+score_value,0,now_value)$new$;
  if position(anchor in definition)=0 then raise exception 'Unexpected offline weekly score update; refusing to patch';end if;
  definition:=replace(definition,anchor,replacement);

  execute definition;
end
$patch$;

do $patch$
declare
  definition text;
  anchor text:='Choose one of the four displayed answers';
begin
  definition:=pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);
  if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia answer-validation message';end if;
  execute replace(definition,anchor,'Choose one of the displayed answers');
end
$patch$;

notify pgrst,'reload schema';
commit;
