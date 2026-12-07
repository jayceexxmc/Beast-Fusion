begin;

-- Larger requests reduce round trips for fast exploration tapping. The server
-- still caps each accepted batch at the trip's remaining required taps.
do $patch$
declare
  body text;
  old text;
  replacement text;
begin
  body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  old:=$old$if coalesce((p_payload->>'count')::integer,1) not between 1 and 20 then raise exception 'Tap batches must contain 1 to 20 taps';end if;$old$;
  replacement:=$new$if coalesce((p_payload->>'count')::integer,1) not between 1 and 100 then raise exception 'Tap batches must contain 1 to 100 taps';end if;$new$;

  if position(old in body)=0 then
    if position('Tap batches must contain 1 to 100 taps' in body)=0 then
      raise exception 'Unexpected Care Den exploration tap batch validation';
    end if;
  else
    body:=replace(body,old,replacement);
    execute body;
  end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
