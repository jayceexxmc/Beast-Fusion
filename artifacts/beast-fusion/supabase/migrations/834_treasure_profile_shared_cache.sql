begin;
set local lock_timeout = '5s';

create or replace function public.bf_treasure_profile_memory_access(p_profile uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to view treasure showcases'; end if;
  if p_profile is null then raise exception 'Choose a player profile'; end if;
  return jsonb_build_object(
    'revision', (
      select revision from public.bf_catalog_memory_revision
      where singleton and ready
    ),
    'favorite_ids', coalesce((
      select jsonb_agg(favorite.treasure_id order by favorite.slot)
      from public.bf_treasure_favorites favorite
      where favorite.user_id = p_profile
        and exists (
          select 1
          from public.bf_treasure_inventory inventory
          where inventory.user_id = p_profile
            and inventory.treasure_id = favorite.treasure_id
            and inventory.quantity > 0
        )
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function public.bf_treasure_profile_memory_access(uuid) from public, anon, authenticated;
grant execute on function public.bf_treasure_profile_memory_access(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;
