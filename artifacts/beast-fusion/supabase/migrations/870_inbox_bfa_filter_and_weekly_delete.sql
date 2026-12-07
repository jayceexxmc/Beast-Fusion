begin;

create or replace function public.bf_inbox_list(p_page integer, p_filter text)
returns jsonb
language plpgsql volatile security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  page integer := greatest(0, least(coalesce(p_page, 0), 1000000));
  message_filter text := coalesce(nullif(btrim(p_filter), ''), 'all');
begin
  if uid is null then
    raise exception 'Sign in required';
  end if;
  if message_filter not in ('all', 'bfa_grade_results') then
    raise exception 'Unsupported Inbox filter';
  end if;
  if message_filter = 'all' then
    return public.bf_inbox_list(page);
  end if;

  perform public.bf_card_grading_settle_due(uid);
  return jsonb_build_object(
    'page', page,
    'total', (
      select count(*)
      from public.bf_inbox_recipients r
      join public.bf_inbox_messages m on m.id = r.message_id
      where r.user_id = uid
        and m.request_payload->>'kind' = 'bfa_grade_result'
    ),
    'unread', (
      select count(*)
      from public.bf_inbox_recipients r
      join public.bf_inbox_messages m on m.id = r.message_id
      where r.user_id = uid
        and r.read_at is null
        and m.request_payload->>'kind' = 'bfa_grade_result'
    ),
    'unclaimed', (
      select count(*)
      from public.bf_inbox_recipients r
      join public.bf_inbox_messages m on m.id = r.message_id
      where r.user_id = uid
        and r.claimed_at is null
        and jsonb_array_length(m.gifts) > 0
        and m.request_payload->>'kind' = 'bfa_grade_result'
    ),
    'messages', (
      select coalesce(jsonb_agg(x.data order by x.sent_at desc, x.id), '[]'::jsonb)
      from (
        select
          m.sent_at,
          m.id,
          jsonb_build_object(
            'id', m.id,
            'title', m.title,
            'body', m.body,
            'action_path', m.action_path,
            'sender_name', m.sender_name,
            'gladiator_result', null,
            'bfa_grade_result',
              case
                when m.request_payload ? 'bfa_grade_result'
                  then m.request_payload->'bfa_grade_result'
                else null
              end,
            'friend_sender_id', null,
            'sent_at', m.sent_at,
            'audience', m.audience,
            'read_at', r.read_at,
            'claimed_at', r.claimed_at,
            'rewards', r.rewards,
            'gifts', (
              select coalesce(jsonb_agg(g.value - 'template'), '[]'::jsonb)
              from jsonb_array_elements(m.gifts) g
            )
          ) as data
        from public.bf_inbox_recipients r
        join public.bf_inbox_messages m on m.id = r.message_id
        where r.user_id = uid
          and m.request_payload->>'kind' = 'bfa_grade_result'
        order by m.sent_at desc, m.id
        limit 20 offset page * 20
      ) x
    )
  );
end
$function$;

create or replace function public.bf_inbox_delete_minigame_weekly_results()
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
    and m.request_payload->>'source' = 'minigame_weekly';
  get diagnostics deleted_count = row_count;
  return jsonb_build_object('deleted', deleted_count);
end
$function$;

revoke all on function public.bf_inbox_list(integer, text) from public, anon, authenticated;
revoke all on function public.bf_inbox_delete_minigame_weekly_results() from public, anon, authenticated;
grant execute on function public.bf_inbox_list(integer, text) to authenticated;
grant execute on function public.bf_inbox_delete_minigame_weekly_results() to authenticated;

notify pgrst, 'reload schema';
commit;
