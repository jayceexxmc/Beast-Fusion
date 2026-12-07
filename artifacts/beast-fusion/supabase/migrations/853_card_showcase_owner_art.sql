-- Keep personal card art private while allowing the owner to preview it in
-- their own showcase. The API removes this path before returning responses.
create or replace function public.bf_card_showcase_card_snapshot(
  p_card uuid,
  p_owner uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select jsonb_build_object(
    'id', c.id,
    'name', coalesce(nullif(trim(c.shared_name), ''), c.name),
    'nickname', case when nullif(trim(c.shared_name), '') is not null
      and c.shared_name is distinct from c.name then c.name else null end,
    'species', coalesce(animal.species, c.species),
    'scientific_name', animal.scientific_name,
    'element', c.element,
    'secondary_element', c.secondary_element,
    'tertiary_element', c.tertiary_element,
    'category', c.category,
    'rarity', c.rarity,
    'power', c.power,
    'is_golden', coalesce(c.is_golden, false),
    'is_monochrome', coalesce(c.is_monochrome, false),
    'standalone_variant_id', c.standalone_variant_id,
    'art_seed', c.art_seed,
    'crop_x', c.crop_x,
    'crop_y', c.crop_y,
    'crop_zoom', c.crop_zoom,
    'shared_image_path', coalesce(
      nullif(trim(c.shared_image_path), ''),
      case when c.image_path like 'shared:%' then c.image_path end
    ),
    'owner_image_path', case
      when p_owner = auth.uid()
        and c.image_path is not null
        and c.image_path not like 'shared:%'
        and c.image_path not like 'discovery:%'
      then c.image_path
      else null
    end,
    'cosmetics', coalesce(public.bf_card_cosmetics(c.id), '{}'::jsonb)
  )
  from public.cards c
  left join public.bf_animal_catalog animal on animal.id = c.source_catalog_id
  where c.id = p_card and c.owner_id = p_owner and c.copies > 0
$function$;
