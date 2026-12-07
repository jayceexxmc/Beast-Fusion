begin;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_get_functiondef(
    'public.bf_complex_match_save_draft(uuid,uuid,jsonb)'::regprocedure
  );
  v_old := $old$if v_match.status <> 'planning' or v_match.turn_deadline_at is null
    or v_match.turn_deadline_at <= clock_timestamp() then$old$;
  v_new := $new$if v_match.status <> 'planning'
    or (not v_match.guest_is_bot and (v_match.turn_deadline_at is null
      or v_match.turn_deadline_at <= clock_timestamp())) then$new$;
  if position(v_old in v_definition) > 0 then
    execute replace(v_definition, v_old, v_new);
  elsif position('not v_match.guest_is_bot and (v_match.turn_deadline_at is null' in v_definition) = 0 then
    raise exception 'Could not safely remove the draft timer from Complex Mode bot matches.';
  end if;

  v_definition := pg_get_functiondef(
    'public.bf_complex_match_commit_resolution(uuid,uuid,integer,jsonb,jsonb,text,uuid)'::regprocedure
  );
  v_old := $old$turn_deadline_at=case when p_status='planning' then clock_timestamp()+interval '15 seconds' else null end,$old$;
  v_new := $new$turn_deadline_at=case when p_status='planning' and not v_match.guest_is_bot
      then clock_timestamp()+interval '15 seconds' else null end,$new$;
  if position(v_old in v_definition) > 0 then
    execute replace(v_definition, v_old, v_new);
  elsif position('p_status=''planning'' and not v_match.guest_is_bot' in v_definition) = 0 then
    raise exception 'Could not safely preserve untimed Complex Mode bot turns after resolution.';
  end if;
end;
$migration$;

update public.bf_complex_matches
set turn_deadline_at = null,
    version = version + 1,
    updated_at = clock_timestamp()
where guest_is_bot
  and status in ('planning', 'resolving')
  and turn_deadline_at is not null;

commit;
