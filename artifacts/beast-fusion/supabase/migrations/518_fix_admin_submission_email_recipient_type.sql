begin;

create or replace function public.bf_admin_submission_email_recipients()
returns table(admin_user_id uuid,email text)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  return query
    select a.user_id,u.email::text
      from public.bf_admin_users a
      join auth.users u on u.id=a.user_id
     where nullif(trim(u.email),'') is not null
     order by a.user_id;
end $$;

revoke all on function public.bf_admin_submission_email_recipients() from public,anon,authenticated;
grant execute on function public.bf_admin_submission_email_recipients() to service_role;

notify pgrst,'reload schema';
commit;
