begin;

create or replace function public.bf_public_lobby_request_keep_accepted_open()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = 'accepted' then
    new.expires_at := '9999-12-31 23:59:59+00'::timestamptz;
  end if;
  return new;
end;
$$;

drop trigger if exists bf_public_lobby_request_keep_accepted_open
  on public.bf_public_lobby_requests;
create trigger bf_public_lobby_request_keep_accepted_open
before insert or update of status, expires_at
on public.bf_public_lobby_requests
for each row
execute function public.bf_public_lobby_request_keep_accepted_open();

update public.bf_public_lobby_requests
set expires_at = '9999-12-31 23:59:59+00'::timestamptz
where status = 'accepted';

revoke all on function public.bf_public_lobby_request_keep_accepted_open()
  from public, anon, authenticated;

commit;
