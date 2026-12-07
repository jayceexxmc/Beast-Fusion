create or replace function public.bf_inbox_mark_all_read()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  marked integer := 0;
begin
  if uid is null then
    raise exception 'Sign in to update your Inbox';
  end if;

  update public.bf_inbox_recipients
  set read_at = clock_timestamp()
  where user_id = uid and read_at is null;
  get diagnostics marked = row_count;

  return jsonb_build_object('marked', marked);
end
$$;

revoke all on function public.bf_inbox_mark_all_read() from public, anon;
grant execute on function public.bf_inbox_mark_all_read() to authenticated;
