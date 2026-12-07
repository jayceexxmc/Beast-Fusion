begin;

create or replace function public.bf_complex_match_visible_appearances(
  p_user uuid,
  p_match uuid,
  p_card_ids uuid[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_match public.bf_complex_matches;
  v_bot_card_ids uuid[] := '{}'::uuid[];
begin
  select * into v_match
  from public.bf_complex_matches m
  where m.id = p_match
    and (m.host_user_id = p_user or m.guest_user_id = p_user);
  if not found then raise exception 'Complex Mode match not found.'; end if;
  if p_user is null or p_card_ids is null or cardinality(p_card_ids) > 32 then
    raise exception 'Invalid Complex Mode card appearance request.';
  end if;

  if v_match.guest_is_bot and v_match.host_user_id = p_user then
    select coalesce(array_agg(distinct (deck_card.value->>'cardId')::uuid), '{}'::uuid[])
    into v_bot_card_ids
    from jsonb_array_elements(coalesce(v_match.state->'players', '[]'::jsonb)) as player(value)
    cross join lateral jsonb_array_elements(coalesce(player.value->'deck', '[]'::jsonb)) as deck_card(value)
    where player.value->>'userId' = '00000000-0000-4000-8000-000000000001'
      and deck_card.value->>'cardId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'card_id', c.id,
      'owner_id', c.owner_id,
      'name', coalesce(nullif(c.shared_name, ''), c.name)
        || case when variant.id is not null then ' · ' || variant.label else '' end,
      'category', c.category,
      'rarity', c.rarity,
      'element', c.element,
      'secondary_element', c.secondary_element,
      'tertiary_element', c.tertiary_element,
      'power', c.power,
      'crop_x', case when variant.image_path is not null then 50 else c.crop_x end,
      'crop_y', case when variant.image_path is not null then 50 else c.crop_y end,
      'crop_zoom', case when variant.image_path is not null then 1 else c.crop_zoom end,
      'is_golden', coalesce(c.is_golden, false),
      'is_monochrome', coalesce(c.is_monochrome, false),
      'is_custom_card',
        exists (
          select 1 from public.bf_custom_public_card_details custom
          where custom.catalog_id = c.source_catalog_id
        ) or exists (
          select 1 from public.bf_ranked_custom_requests custom
          where custom.card_id = c.id and custom.user_id = c.owner_id and custom.status = 'approved'
        ),
      'species', c.species,
      'scientific_name', (
        select animal.scientific_name
        from public.bf_animal_catalog animal
        where animal.id = c.source_catalog_id
      ),
      'art_seed', c.art_seed,
      'variant_id', variant.id,
      'variant_label', variant.label,
      'cosmetics', public.bf_card_cosmetics(c.id),
      'art_path', case
        when variant.image_path is not null then 'shared:' || variant.image_path
        when c.category = 'Fusion'
          and c.shared_image_path is not null
          and (
            c.image_path = c.owner_id::text || '/reward-fusions/' || c.id::text || '.jpg'
            or c.image_path = c.owner_id::text || '/fusions/' || c.id::text || '.jpg'
            or c.image_path ~ ('^' || c.owner_id::text || '/fusions/generated/[0-9a-f-]{36}[.]jpg$')
          ) then 'shared:' || c.shared_image_path
        when c.image_path is not null
          and c.image_path like c.owner_id::text || '/%'
          and (
            c.owner_id = p_user
            or coalesce(
              (
                select sharing.share_private_art
                from public.bf_complex_art_sharing_overrides sharing
                where sharing.user_id = c.owner_id and sharing.card_id = c.id
              ),
              (
                select settings.share_default
                from public.bf_complex_art_sharing_settings settings
                where settings.user_id = c.owner_id
              ),
              false
            )
          ) then c.image_path
        when c.image_path is not null
          and c.image_path like c.owner_id::text || '/%'
          and c.shared_image_path is not null then 'shared:' || c.shared_image_path
        when c.image_path is not null
          and c.image_path like c.owner_id::text || '/%' then null
        when c.image_path is not null then c.image_path
        when c.shared_image_path is not null then 'shared:' || c.shared_image_path
        else null
      end
    ) order by c.id), '[]'::jsonb)
    from (
      select distinct owned.id
      from public.cards owned
      where owned.id = any(p_card_ids)
        and owned.copies > 0
        and (
          (owned.owner_id = v_match.host_user_id and exists (
            select 1 from public.bf_complex_decks d
            where d.id = v_match.host_deck_id
              and d.owner_id = owned.owner_id
              and owned.id = any(d.card_ids)
          ))
          or (owned.owner_id = v_match.guest_user_id and exists (
            select 1 from public.bf_complex_decks d
            where d.id = v_match.guest_deck_id
              and d.owner_id = owned.owner_id
              and owned.id = any(d.card_ids)
          ))
          or (
            v_match.guest_is_bot
            and v_match.host_user_id = p_user
            and owned.owner_id = v_match.host_user_id
            and owned.id = any(v_bot_card_ids)
          )
        )
    ) selected
    join public.cards c on c.id = selected.id
    left join public.bf_variant_equips equipped
      on equipped.card_id = c.id and equipped.user_id = c.owner_id
    left join public.bf_card_variants variant on variant.id = equipped.variant_id
  );
end;
$$;

revoke all on function public.bf_complex_match_visible_appearances(uuid, uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.bf_complex_match_visible_appearances(uuid, uuid, uuid[])
  to service_role;

commit;
