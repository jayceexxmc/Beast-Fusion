begin;

create or replace function public.bf_inbox_delete(p_message uuid)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  deleted_count integer;
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;
  delete from public.bf_inbox_recipients
  where user_id = uid and message_id = p_message;
  get diagnostics deleted_count = row_count;
  if deleted_count = 0 then
    raise exception 'Message not found';
  end if;
  return jsonb_build_object('ok', true);
end
$function$;

create or replace function public.bf_inbox_delete_minigame_messages()
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  deleted_count integer;
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;
  delete from public.bf_inbox_recipients r
  using public.bf_inbox_messages m
  where r.user_id = uid
    and m.id = r.message_id
    and (
      m.request_payload->>'kind' in ('care_decathlon_results', 'gladiator_pit_result')
      or m.request_payload->>'care_level_ready' = 'true'
    );
  get diagnostics deleted_count = row_count;
  return jsonb_build_object('deleted', deleted_count);
end
$function$;

revoke all on function public.bf_inbox_delete(uuid) from public, anon, authenticated;
revoke all on function public.bf_inbox_delete_minigame_messages() from public, anon, authenticated;
grant execute on function public.bf_inbox_delete(uuid) to authenticated;
grant execute on function public.bf_inbox_delete_minigame_messages() to authenticated;

notify pgrst, 'reload schema';
commit;
