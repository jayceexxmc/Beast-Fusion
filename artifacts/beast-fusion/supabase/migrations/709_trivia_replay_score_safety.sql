begin;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_answer(uuid,uuid,uuid)'::regprocedure);
 anchor:='score=score+case when correct_value then 1 else 0 end,';
 replacement:='score=score+case when correct_value and new_answer then 1 else 0 end,';
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia score update';end if;
 definition:=replace(definition,anchor,replacement);

 anchor:=$old$if correct_value then
   insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)$old$;
 replacement:=$new$if correct_value and new_answer then
   insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia weekly score update';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.bf_bible_trivia_offline_complete(uuid,uuid,uuid,jsonb)'::regprocedure);
 anchor:=$old$score_value:=score_value+1;
   running_score:=running_score+1;
   $old$;
 replacement:='';
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia offline score accumulation';end if;
 definition:=replace(definition,anchor,replacement);

 anchor:='new_answer:=inserted_count>0;';
 replacement:=$new$new_answer:=inserted_count>0;
   if is_correct_value and new_answer then
    score_value:=score_value+1;
    running_score:=running_score+1;
   end if;$new$;
 if position(anchor in definition)=0 then raise exception 'Unexpected Bible Trivia offline answer ledger';end if;
 execute replace(definition,anchor,replacement);
end $patch$;

notify pgrst,'reload schema';
commit;
