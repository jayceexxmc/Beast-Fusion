begin;
set local lock_timeout='5s';

create or replace function public.bf_crate_reward_options()
returns jsonb
language sql
stable
security definer
set search_path to 'public','pg_temp'
as $function$
  with options(kind,item_key,label,category,image_path) as (
    select 'resource'::text,v.item_key,v.label,'Resources'::text,null::text
    from (values
      ('coins'::text,'Coins'::text),
      ('food','Food'),
      ('fusion_cells','Fusion Cells'),
      ('pet_pills','Pet Pills'),
      ('coin_shields','Coin Shields'),
      ('account_xp','Account XP'),
      ('pet_xp','Active Pet XP'),
      ('variant_tokens','Variant Tokens')
    ) as v(item_key,label)
    union all
    select 'catalog_card',a.id::text,a.name||' · '||a.rarity||' · Power '||a.power||case when d.exclusive then ' · Exclusive reward-only' else '' end,'Creature cards',d.image_path
    from public.bf_active_animal_catalog a
    join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where nullif(btrim(d.image_path),'') is not null
    union all
    select 'catalog_card',a.id::text,a.name||' · '||a.rarity||' · Power '||a.power,'Creature cards',d.image_path
    from public.bf_animal_catalog a
    join public.bf_custom_public_card_details custom on custom.catalog_id=a.id
    join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where not coalesce(d.retired,false)
      and not coalesce(d.exclusive,false)
      and nullif(btrim(d.image_path),'') is not null
    union all
    select 'standalone_variant_card',v.id::text,v.label||' · Standalone card','Standalone variant cards',v.image_path
    from public.bf_card_variants v
    where v.active and v.standalone_stats is not null
      and public.bf_variant_stats_valid(v.standalone_stats)
      and v.image_path is not null
      and v.raid_event_id is null and v.room_raid_template_id is null and not v.ranked_prize
    union all
    select 'variant',source.id::text,coalesce(public.bf_variant_parent(source.parent_identity),'Creature')||' · '||source.label,'Card variants',source.image_path
    from public.bf_crate_variant_pool v
    join public.bf_card_variants source on source.id=v.id
    where source.standalone_stats is null
    union all
    select 'cosmetic',c.kind||':'||c.key,c.name||case when c.exclusive then ' · Exclusive' else '' end,'Card cosmetics',c.image_path
    from public.bf_cosmetic_catalog c
    union all
    select 'avatar_cosmetic',a.cosmetic_type||':'||a.cosmetic_key,a.display_name||case when a.is_exclusive then ' · Exclusive' else '' end,'Avatar cosmetics',a.image_path
    from public.bf_avatar_cosmetic_catalog a
    union all
    select 'username_effect',e.key,e.name,'Username cosmetics',null::text
    from public.bf_ranked_effects e
    union all
    select 'crate',c.key,c.name,'Unopened crates',c.image_path
    from public.bf_crate_types c
    where c.enabled and c.key not in ('mythic_plus','unique')
    union all
    select 'cosmetic','random_nonexclusive','Random non-exclusive cosmetic','Card cosmetics',null::text
  )
  select coalesce(jsonb_agg(
    jsonb_build_object('kind',kind,'key',item_key,'label',label,'category',category,'image_path',image_path)
    order by category,label
  ),'[]'::jsonb)
  from options
$function$;

commit;
