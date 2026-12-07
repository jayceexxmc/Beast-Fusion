begin;

create or replace function public.bf_profanity_column_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Temporary user-requested pause; restore the multilingual check when re-enabled.
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
