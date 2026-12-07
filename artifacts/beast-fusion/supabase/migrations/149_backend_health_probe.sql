begin;

-- A tiny, read-only row check for operations diagnostics. It reveals no table
-- contents and can only be executed with the server-side service role.
create or replace function public.bf_backend_health()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1
    from public.bf_animal_catalog
    limit 1
  )
$$;

revoke all on function public.bf_backend_health() from public, anon, authenticated;
grant execute on function public.bf_backend_health() to service_role;

notify pgrst, 'reload schema';
commit;
