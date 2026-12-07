-- Bot matches are played locally and replay-verified after completion.
-- Keep the PvP timer unchanged while allowing delayed bot-result uploads.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_get_functiondef('public.bf_complex_match_start(uuid,uuid,jsonb)'::regprocedure);
  v_old := $old$turn_deadline_at = clock_timestamp() + interval '60 seconds',$old$;
  v_new := $new$turn_deadline_at = case when guest_is_bot then null else clock_timestamp() + interval '60 seconds' end,$new$;
  if position(v_old in v_definition) > 0 then
    execute replace(v_definition, v_old, v_new);
  elsif position(v_new in v_definition) = 0 then
    raise exception 'Could not safely update bf_complex_match_start deadline behavior.';
  end if;

  v_definition := pg_get_functiondef('public.bf_complex_match_commit_resolution(uuid,uuid,integer,jsonb,jsonb,text,uuid)'::regprocedure);
  v_old := $old$turn_deadline_at = case when p_status = 'planning' then clock_timestamp() + interval '60 seconds' else null end,$old$;
  v_new := $new$turn_deadline_at = case when p_status = 'planning' and not v_match.guest_is_bot then clock_timestamp() + interval '60 seconds' else null end,$new$;
  if position(v_old in v_definition) > 0 then
    execute replace(v_definition, v_old, v_new);
  elsif position(v_new in v_definition) = 0 then
    raise exception 'Could not safely update bf_complex_match_commit_resolution deadline behavior.';
  end if;

  v_definition := pg_get_functiondef('public.bf_complex_match_submit(uuid,uuid,integer,jsonb)'::regprocedure);
  v_old := $old$if v_match.turn_deadline_at is null or v_match.turn_deadline_at <= clock_timestamp() then$old$;
  v_new := $new$if not v_match.guest_is_bot and (v_match.turn_deadline_at is null or v_match.turn_deadline_at <= clock_timestamp()) then$new$;
  if position(v_old in v_definition) > 0 then
    execute replace(v_definition, v_old, v_new);
  elsif position(v_new in v_definition) = 0 then
    raise exception 'Could not safely update bf_complex_match_submit timer validation.';
  end if;

  v_definition := pg_get_functiondef('public.bf_complex_match_process_deadline(uuid,uuid)'::regprocedure);
  v_old := $old$if v_match.status <> 'planning' or v_match.turn_deadline_at is null$old$;
  v_new := $new$if v_match.guest_is_bot or v_match.status <> 'planning' or v_match.turn_deadline_at is null$new$;
  if position(v_old in v_definition) > 0 then
    execute replace(v_definition, v_old, v_new);
  elsif position(v_new in v_definition) = 0 then
    raise exception 'Could not safely disable deadlines in bf_complex_match_process_deadline.';
  end if;
end;
$migration$;

update public.bf_complex_matches
set turn_deadline_at = null
where guest_is_bot
  and status in ('planning', 'resolving')
  and turn_deadline_at is not null;
