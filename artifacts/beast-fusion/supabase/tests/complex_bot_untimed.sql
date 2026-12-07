\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_draft text := pg_get_functiondef(
    'public.bf_complex_match_save_draft(uuid,uuid,jsonb)'::regprocedure
  );
  v_submit text := pg_get_functiondef(
    'public.bf_complex_match_submit(uuid,uuid,integer,jsonb)'::regprocedure
  );
  v_commit text := pg_get_functiondef(
    'public.bf_complex_match_commit_resolution(uuid,uuid,integer,jsonb,jsonb,text,uuid)'::regprocedure
  );
  v_deadline text := pg_get_functiondef(
    'public.bf_complex_match_process_deadline(uuid,uuid)'::regprocedure
  );
begin
  if position('not v_match.guest_is_bot and (v_match.turn_deadline_at is null' in v_draft) = 0
    or position('not v_match.guest_is_bot and (v_match.turn_deadline_at is null' in v_submit) = 0 then
    raise exception 'Bot matches must be allowed to save and submit without a turn deadline.';
  end if;
  if position('p_status=''planning'' and not v_match.guest_is_bot' in v_commit) = 0 then
    raise exception 'Bot matches must remain untimed after turn resolution.';
  end if;
  if position('if v_match.guest_is_bot or v_match.status <> ''planning''' in v_deadline) = 0 then
    raise exception 'Deadline processing must continue to ignore bot matches.';
  end if;
  raise notice 'PASS: bot-match drafts, submissions, and resolved turns do not require a turn deadline.';
end;
$test$;

rollback;
