-- Fix the read-only inventory lookup without changing gift grants or receipts.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
create or replace function public.bf_admin_player_gift_options(p_uid uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  profile_row public.profiles%rowtype;
  active_until timestamptz;
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  select * into profile_row from public.profiles where id=p_uid;
  if not found then raise exception 'Player account not found'; end if;
  select max(expires_at) into active_until from public.bf_supporter_entitlements
    where user_id=p_uid and expires_at>clock_timestamp();
  return jsonb_build_object(
    'coin_shields',coalesce((select balance from public.bf_coin_shields where user_id=p_uid),0),
    'avatar_cosmetics',coalesce((select jsonb_agg(jsonb_build_object(
      'type',c.cosmetic_type,'key',c.cosmetic_key,'name',c.display_name
    ) order by c.cosmetic_type,c.display_name) from public.bf_avatar_cosmetic_catalog c),'[]'::jsonb),
    'owned_avatar_cosmetics',coalesce((select jsonb_agg(jsonb_build_object(
      'type',c.cosmetic_type,'key',c.cosmetic_key
    )) from public.bf_avatar_cosmetics c where c.user_id=p_uid),'[]'::jsonb),
    'username_effects',coalesce((select jsonb_agg(jsonb_build_object(
      'key',e.key,'name',e.name,
      'owned',exists(select 1 from public.bf_ranked_effect_ownership o where o.user_id=p_uid and o.effect_key=e.key),
      'equipped',coalesce(profile_row.username_effect=e.key or
        (profile_row.temporary_username_effect=e.key and profile_row.temporary_username_effect_until>clock_timestamp()),false)
    ) order by e.name) from public.bf_ranked_effects e),'[]'::jsonb),
    'username_effect',profile_row.username_effect,
    'temporary_username_effect',profile_row.temporary_username_effect,
    'temporary_username_effect_until',profile_row.temporary_username_effect_until,
    'supporter_until',active_until
  );
end $$;
revoke all on function public.bf_admin_player_gift_options(uuid) from public,anon,authenticated;
grant execute on function public.bf_admin_player_gift_options(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
