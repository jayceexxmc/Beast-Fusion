begin;

-- Extend both the first planning window and every subsequent turn without
-- replacing the existing server-side match rules.
do $$
declare
  v_function record;
  v_definition text;
  v_updated_definition text;
  v_old_literal constant text := 'interval ''15 seconds''';
  v_new_literal constant text := 'interval ''30 seconds''';
  v_occurrences integer;
  v_functions_seen integer := 0;
  v_functions_changed integer := 0;
begin
  for v_function in
    select p.oid, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (
        (p.proname = 'bf_complex_match_start'
          and pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_match uuid, p_state jsonb')
        or
        (p.proname = 'bf_complex_match_commit_resolution'
          and pg_get_function_identity_arguments(p.oid) = 'p_user uuid, p_match uuid, p_version integer, p_state jsonb, p_events jsonb, p_status text, p_winner uuid')
      )
  loop
    v_functions_seen := v_functions_seen + 1;
    v_definition := pg_get_functiondef(v_function.oid);
    v_occurrences := (
      length(v_definition) - length(replace(v_definition, v_old_literal, ''))
    ) / length(v_old_literal);

    if v_occurrences = 1 then
      v_updated_definition := replace(v_definition, v_old_literal, v_new_literal);
      execute v_updated_definition;
      v_functions_changed := v_functions_changed + 1;
    elsif v_occurrences = 0 and position(v_new_literal in v_definition) > 0 then
      -- Safe to rerun if this function was already updated.
      null;
    else
      raise exception 'Unexpected turn timer definition in %; inspect before applying the 30-second timer migration', v_function.proname;
    end if;
  end loop;

  if v_functions_seen <> 2 then
    raise exception 'Expected both Complex Mode turn-timer functions; found %', v_functions_seen;
  end if;

  if v_functions_changed > 0 then
    -- Existing 15-second turns keep their elapsed time and gain 15 seconds.
    update public.bf_complex_matches
    set turn_deadline_at = turn_deadline_at + interval '15 seconds',
        updated_at = clock_timestamp()
    where status = 'planning'
      and turn_deadline_at is not null;
  end if;
end;
$$;

commit;
