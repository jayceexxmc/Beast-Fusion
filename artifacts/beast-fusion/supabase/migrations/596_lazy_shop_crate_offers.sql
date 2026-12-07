begin;
set local lock_timeout = '5s';

create or replace function public.bf_shop_crate_offer(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'Sign in to view Shop offers';
  end if;
  if p_key is null or not exists (
    select 1 from public.bf_crate_types where key = p_key
  ) then
    raise exception 'Unknown crate';
  end if;
  return public.bf_crate_config(p_key);
end
$function$;

revoke all on function public.bf_shop_crate_offer(text) from public, anon;
grant execute on function public.bf_shop_crate_offer(text) to authenticated;

notify pgrst, 'reload schema';
commit;
