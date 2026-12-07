begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $patch$
declare
  v_definition text;
  v_count integer;
  v_old_declaration text := $old$
  v_roll_index integer;
  v_used integer;$old$;
  v_new_declaration text := $new$
  v_roll_index integer;
  v_reroll_attempt integer;
  v_used integer;$new$;
  v_old_loop text := $old_loop$
  v_rolls := '[]'::jsonb;
  for v_roll_index in 1..v_roll_count loop
    v_seed := mod(v_seed * 1664525 + 1013904223, 4294967296);
    v_roll := (v_seed % 4)::integer + 1;
    v_rolls := v_rolls || jsonb_build_array(v_roll);
    v_new_sum := v_new_sum + v_roll;
  end loop;$old_loop$;
  v_new_loop text := $new_loop$
  v_reroll_attempt := 0;
  loop
    v_rolls := '[]'::jsonb;
    v_new_sum := 0;
    for v_roll_index in 1..v_roll_count loop
      v_seed := mod(v_seed * 1664525 + 1013904223, 4294967296);
      v_roll := (v_seed % 4)::integer + 1;
      v_rolls := v_rolls || jsonb_build_array(v_roll);
      v_new_sum := v_new_sum + v_roll;
    end loop;
    exit when v_new_sum <> v_old_sum;

    v_reroll_attempt := v_reroll_attempt + 1;
    if v_reroll_attempt >= 32 then
      v_roll := ((v_rolls->>0)::integer % 4) + 1;
      v_new_sum := v_new_sum - (v_rolls->>0)::integer + v_roll;
      v_rolls := jsonb_set(v_rolls, '{0}', to_jsonb(v_roll), true);
      exit;
    end if;
  end loop;$new_loop$;
begin
  v_definition := pg_get_functiondef(
    'public.bf_complex_match_reroll_power(uuid,uuid,text)'::regprocedure
  );
  if v_definition is null then
    raise exception 'The Complex Mode Power reroll function was not found.';
  end if;

  v_count := (length(v_definition) - length(replace(v_definition, v_old_declaration, '')))
    / length(v_old_declaration);
  if v_count = 1 then
    v_definition := replace(v_definition, v_old_declaration, v_new_declaration);
  elsif v_count = 0 and position(v_new_declaration in v_definition) > 0 then
    null;
  else
    raise exception 'Could not locate the reroll function declaration exactly once.';
  end if;

  v_count := (length(v_definition) - length(replace(v_definition, v_old_loop, '')))
    / length(v_old_loop);
  if v_count = 1 then
    v_definition := replace(v_definition, v_old_loop, v_new_loop);
  elsif v_count = 0 and position(v_new_loop in v_definition) > 0 then
    null;
  else
    raise exception 'Could not locate the Power reroll loop exactly once.';
  end if;

  execute v_definition;
end
$patch$;

commit;
