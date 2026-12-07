begin;

-- Playpen quick-feed submits the exact hunger-restoring quantity in one
-- request. Keep normal feed bundles unchanged and trim the quick-feed batch
-- Keep XP carry-forward intact while leaving regular feed bundles unchanged.
do $patch$
declare
  body text;
  old text;
  replacement text;
begin
  body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  old:=$old$   if coalesce(p_payload->>'quantity','1')='max' then
     n:=w.food;
    else
     if coalesce(p_payload->>'quantity','1') not in('1','5','10','20') then raise exception 'Choose 1, 5, 10, 20 meals or Max';end if;
     n:=coalesce(p_payload->>'quantity','1')::integer;
    end if;$old$;
  replacement:=$new$   if coalesce(p_payload->>'quick_feed','false')='true' then
     if coalesce(p_payload->>'quantity','') !~ '^(1|2|3|4|5|6|7|8|9|10)$' then
      raise exception 'Choose a valid quick-feed quantity';
     end if;
     n:=(p_payload->>'quantity')::integer;
    elsif coalesce(p_payload->>'quantity','1')='max' then
     n:=w.food;
    else
     if coalesce(p_payload->>'quantity','1') not in('1','5','10','20') then raise exception 'Choose 1, 5, 10, 20 meals or Max';end if;
     n:=coalesce(p_payload->>'quantity','1')::integer;
    end if;$new$;

  if position(old in body)=0 then
    if position('p_payload->>''quick_feed'',''false'')=''true''' in body)=0 then
      raise exception 'Unexpected Care Den quick-feed implementation';
    end if;
  else
    body:=replace(body,old,replacement);
    execute body;
  end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
