begin;
set local lock_timeout = '5s';

create or replace function public.bf_catalog_memory_snapshot_extended()
returns json language sql stable security definer set search_path=public,pg_temp as $$
  select json_build_object(
    'base', public.bf_catalog_memory_snapshot_compact(),
    'special', json_build_object(
      'cosmetics', (
        select coalesce(json_agg(row_to_json(c)), '[]'::json)
        from (
          select kind, key, name, symbol, image_path, exclusive, particle_duration_ms
          from public.bf_cosmetic_catalog
        ) c
      ),
      'treasures', (
        select coalesce(json_agg(row_to_json(t) order by t.created_at desc, t.id), '[]'::json)
        from (
          select id, name, rarity, image_path, sell_value, active, created_at, updated_at
          from public.bf_treasure_catalog
        ) t
      ),
      'fakimals', (
        select coalesce(json_agg(row_to_json(f) order by f.created_at desc, f.name, f.id), '[]'::json)
        from (
          select id, name, element, secondary_element, tertiary_element, power, rarity, image_path,
            still_image_path, animated_image_path, complex_ability_id, created_at, updated_at
          from public.bf_fakimal_catalog
        ) f
      ),
      'trophies', (
        select coalesce(json_agg(row_to_json(t) order by t.created_at desc, t.id), '[]'::json)
        from (
          select id, name, image_path, active, created_at, updated_at, is_public, owner_id, machine_id
          from public.bf_trophy_catalog
        ) t
      ),
      'trophy_machines', (
        select coalesce(json_agg(row_to_json(m) order by m.sort_order, m.created_at, m.id), '[]'::json)
        from (
          select id, name, roll_cost, image_path, active, sort_order, created_at, updated_at
          from public.bf_trophy_machines
        ) m
      ),
      'fusions', (
        select coalesce(json_agg(row_to_json(f)), '[]'::json)
        from (
          select d.identity, d.rarity, coalesce(s.retired, false) retired
          from public.bf_discoveries d
          left join public.bf_shared_defaults s using (identity)
          where d.kind = 'fusion'
        ) f
      ),
      'global_variant_parents', (
        select coalesce(json_agg(parent), '[]'::json)
        from (
          select distinct c.discovery_identity parent
          from public.cards c
          join (
            select distinct parent_identity
            from public.bf_card_variants
            where parent_identity not like 'animal:%'
          ) v on v.parent_identity = c.discovery_identity
        ) p
      ),
      'variants', (
        select coalesce(json_agg(row_to_json(v) order by v.label, v.id), '[]'::json)
        from (
          select v.id, v.parent_identity, v.label, v.image_path, v.active, v.founder_username,
            v.founder_id, v.discovered_at,
            v.exclusive or v.ranked_prize or v.raid_event_id is not null
              or v.room_raid_template_id is not null exclusive,
            v.ranked_prize, v.beastdoku_reward, v.art_uploaded_at, v.standalone_stats,
            v.raid_event_id, v.room_raid_template_id, coalesce(s.retired, false) retired,
            v.image_path is not null has_art, v.discovered_at is not null discovered,
            (lower(coalesce(v.label, '')) ~ '(^|[^[:alpha:]])animated([^[:alpha:]]|$)'
              or right(lower(coalesce(v.image_path, '')), 4) = '.gif') animated,
            coalesce(v.parent_identity like 'animal:%', false) animal_parent
          from public.bf_card_variants v
          left join public.bf_shared_defaults s on s.identity = v.parent_identity
        ) v
      )
    )
  )
$$;

create function public.bf_treasure_memory_access()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to view your treasures'; end if;
  return jsonb_build_object(
    'revision', (
      select revision from public.bf_catalog_memory_revision
      where singleton and ready
    ),
    'owned', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', inventory.treasure_id,
        'quantity', inventory.quantity,
        'acquired_at', inventory.acquired_at
      ) order by inventory.treasure_id)
      from public.bf_treasure_inventory inventory
      where inventory.user_id = uid and inventory.quantity > 0
    ), '[]'::jsonb),
    'favorite_ids', coalesce((
      select jsonb_agg(favorite.treasure_id order by favorite.slot)
      from public.bf_treasure_favorites favorite
      where favorite.user_id = uid
        and exists (
          select 1
          from public.bf_treasure_inventory inventory
          where inventory.user_id = uid
            and inventory.treasure_id = favorite.treasure_id
            and inventory.quantity > 0
        )
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function public.bf_catalog_memory_snapshot_extended(),
  public.bf_treasure_memory_access() from public, anon, authenticated;
grant execute on function public.bf_catalog_memory_snapshot_extended() to service_role;
grant execute on function public.bf_treasure_memory_access() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

begin;
set local lock_timeout = '500ms';
create or replace trigger bf_treasures_memory_changed
  after insert or update or delete on public.bf_treasure_catalog
  for each row execute function public.bf_special_catalog_changed();
commit;
