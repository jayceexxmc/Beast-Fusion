begin;
set local lock_timeout='5s';

do $animal_quiz_initial_prefetch$
declare
  definition text;
  old_batch text:='for i in 1..20 loop';
  new_batch text:='for i in 1..50 loop';
  old_offset_guard text:='or p_after_count<20 or mod(p_after_count,20)<>0 then';
  new_offset_guard text:='or p_after_count<20 or (mod(p_after_count,20)<>0 and (p_after_count<50 or mod(p_after_count-50,20)<>0)) then';
begin
  definition:=pg_get_functiondef(
    'public.bf_animal_quiz_offline_prepare(uuid)'::regprocedure
  );
  if position(new_batch in definition)=0 then
    if position(old_batch in definition)=0 then
      raise exception 'Unexpected Animal Art Quiz preparation batch; refusing to patch';
    end if;
    execute replace(definition,old_batch,new_batch);
  end if;

  definition:=pg_get_functiondef(
    'public.bf_animal_quiz_offline_extend(uuid,uuid,integer)'::regprocedure
  );
  if position(new_offset_guard in definition)=0 then
    if position(old_offset_guard in definition)=0 then
      raise exception 'Unexpected Animal Art Quiz extension boundary; refusing to patch';
    end if;
    execute replace(definition,old_offset_guard,new_offset_guard);
  end if;
end
$animal_quiz_initial_prefetch$;

notify pgrst,'reload schema';
commit;
