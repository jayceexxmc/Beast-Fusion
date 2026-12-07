begin;

do $patch$
declare
  definition text;
  old_update text := $old$update public.bf_care_active set exploration=jsonb_set(exploration,'{taps}',to_jsonb(n)) where user_id=uid;$old$;
  new_update text := $new$update public.bf_care_active
    set exploration=case when coalesce((p_payload->>'playpen')::boolean,false) then
      jsonb_set(
        jsonb_set(
          jsonb_set(exploration,'{taps}',to_jsonb(n)),
          '{ends_at}',
          to_jsonb((
            (a.exploration->>'ends_at')::timestamptz
            - interval '1 minute' * (
              (a.exploration->>'minutes')::double precision
              * case
                  when coalesce(a.exploration->>'tap_time_rule','')='equal_share'
                    then (n-(a.exploration->>'taps')::integer)::double precision
                  else n::double precision
                end
              / greatest(1,(a.exploration->>'required_taps')::integer)::double precision
            )
          )::text)
        ),
        '{tap_time_rule}',to_jsonb('equal_share'::text)
      )
    else jsonb_set(exploration,'{taps}',to_jsonb(n))
    end
    where user_id=uid;$new$;
begin
  definition:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  if position(old_update in definition)>0 then
    if length(definition)-length(replace(definition,old_update,''))<>length(old_update) then
      raise exception 'Unexpected duplicate Care Den exploration tap update';
    end if;
    execute replace(definition,old_update,new_update);
  elsif position(new_update in definition)>0 then
    null;
  else
    raise exception 'Unexpected Care Den exploration tap implementation';
  end if;
end
$patch$;

notify pgrst, 'reload schema';
commit;
