begin;

alter table public.bf_crate_types
  drop constraint if exists bf_crate_types_card_count_range;
alter table public.bf_crate_types
  add constraint bf_crate_types_card_count_range
  check (
    card_count between 0 and 20
    and (card_count > 0 or key in ('cosmetic', 'variant_pack'))
  );

do $patch_admin_crate$
declare
  definition text := pg_get_functiondef('public.bf_admin_save_crate_before_dual_art_356(jsonb)'::regprocedure);
  old text;
  replacement text;
begin
  old := $old$(v_cards not between 0 and 20 or (v_cards=0 and k<>'cosmetic'))$old$;
  replacement := $new$(v_cards not between 0 and 20 or (v_cards=0 and k not in('cosmetic','variant_pack')))$new$;
  if position(old in definition) > 0 then
    definition := replace(definition, old, replacement);
  elsif position('v_cards=0 and k not in(''cosmetic'',''variant_pack'')' in definition) = 0 then
    raise exception 'Unexpected admin crate card-count validation';
  end if;

  old := $old$if k='cosmetic' and (v_cards<>0 or v_new_count<>0 or v_duplicate_count<>0) then
    raise exception 'Cosmetic crates cannot include animal cards';
  end if;
  if not(p_payload ? 'rarity_weights') or p_payload->'rarity_weights'='null'::jsonb then weights:=null;$old$;
  replacement := $new$if k='cosmetic' and (v_cards<>0 or v_new_count<>0 or v_duplicate_count<>0) then
    raise exception 'Cosmetic crates cannot include animal cards';
  end if;
  if k='variant_pack' and (
    v_cards<>0 or v_new_count<>0 or v_duplicate_count<>0
    or v_duplicate_chance<>0 or v_bonus_chance<>0 or v_element is not null
  ) then
    raise exception 'Variant Packs cannot include animal cards or card-draw settings';
  end if;
  if not(p_payload ? 'rarity_weights') or p_payload->'rarity_weights'='null'::jsonb then weights:=null;$new$;
  if position(old in definition) > 0 then
    definition := replace(definition, old, replacement);
  elsif position('Variant Packs cannot include animal cards or card-draw settings' in definition) = 0 then
    raise exception 'Unexpected admin crate cardless validation';
  end if;
  execute definition;
end
$patch_admin_crate$;

create or replace function public.bf_crate_config(p_key text)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  cfg jsonb;
  c public.bf_crate_types;
  cosmetic_count integer;
  variant_count integer;
begin
  cfg := public.bf_crate_config_before_dual_art_356(p_key);
  select * into c from public.bf_crate_types where key=p_key;
  if not found then raise exception 'Unknown crate'; end if;

  if p_key='cosmetic' then
    select count(*)::integer into cosmetic_count
    from public.bf_cosmetic_catalog
    where not exclusive and key not in ('outline-black','outline-white');

    cfg := cfg || jsonb_build_object(
      'card_count',0,
      'catalog_size',cosmetic_count,
      'odds','[]'::jsonb,
      'available',c.enabled and cosmetic_count>0,
      'unavailable_reason',case
        when not c.enabled then 'This crate is not available right now.'
        when cosmetic_count=0 then 'No eligible non-exclusive cosmetics are available right now.'
        else null
      end,
      'reward_only',false,
      'guaranteed_new_cards',0,
      'guaranteed_duplicate_cards',0,
      'duplicate_chance',0,
      'bonus_copy_chance',0,
      'fusion_cell_chance',0,
      'food_min',c.food_min,
      'food_max',c.food_max,
      'coins_min',c.coins_min,
      'coins_max',c.coins_max,
      'draw_rule','Each crate guarantees one random non-exclusive collectible cosmetic and 10–25 food. Every eligible cosmetic is equally likely.'
    );
  elsif p_key='variant_pack' then
    select count(*)::integer into variant_count
    from public.bf_crate_variant_pool pool
    join public.bf_card_variants variant on variant.id=pool.id
    where not variant.exclusive
      and variant.raid_event_id is null
      and variant.room_raid_template_id is null
      and not variant.ranked_prize;

    cfg := cfg || jsonb_build_object(
      'card_count',0,
      'catalog_size',variant_count,
      'odds','[]'::jsonb,
      'available',c.enabled and variant_count>0,
      'unavailable_reason',case
        when not c.enabled then 'This pack is not available right now.'
        when variant_count=0 then 'No eligible non-exclusive variants are available right now.'
        else null
      end,
      'reward_only',false,
      'guaranteed_new_cards',0,
      'guaranteed_duplicate_cards',0,
      'duplicate_chance',0,
      'bonus_copy_chance',0,
      'fusion_cell_chance',c.fusion_cell_chance,
      'food_min',c.food_min,
      'food_max',c.food_max,
      'coins_min',c.coins_min,
      'coins_max',c.coins_max,
      'draw_rule','Every pack guarantees one uniformly selected active, non-exclusive variant from the eligible variant pool. The art-only setting is respected; already-owned variants may be drawn again.'
    );
  end if;

  return cfg || jsonb_build_object(
    'image_path',c.closed_image_path,
    'closed_image_path',c.closed_image_path,
    'open_image_path',c.open_image_path,
    'pack_closed_image_path',c.pack_closed_image_path,
    'pack_open_image_path',c.pack_open_image_path
  );
end
$$;

create or replace function public.bf_crate_variant_drop()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v public.bf_card_variants;
  added integer;
begin
  if new.crate_key<>'variant_pack' and public.bf_random_int(50)<>0 then
    return new;
  end if;

  select cv.* into v
  from public.bf_card_variants cv
  where cv.id in(select id from public.bf_crate_variant_pool)
    and not cv.exclusive
    and cv.raid_event_id is null
    and cv.room_raid_template_id is null
    and not cv.ranked_prize
  order by case
      when nullif(current_setting('bf.crate_preload_seed',true),'') is null then gen_random_uuid()::text
      else md5(current_setting('bf.crate_preload_seed',true)||cv.id::text)
    end
  limit 1
  for update;

  if v.id is null then
    if new.crate_key='variant_pack' then
      raise exception 'No eligible non-exclusive variants are available right now.';
    end if;
    return new;
  end if;

  update public.bf_card_variants
    set founder_id=new.user_id,
        founder_username=(select username from public.profiles where id=new.user_id)
    where id=v.id and discovered_at is null;
  insert into public.bf_variant_ownership(user_id,variant_id)
    values(new.user_id,v.id) on conflict do nothing;
  get diagnostics added=row_count;
  update public.bf_crate_openings
    set variant=public.bf_variant_info(v.id)||jsonb_build_object('already_owned',added=0)
    where id=new.id;
  return new;
end
$$;

insert into public.bf_crate_types(
  key,name,element,cost_multiplier,rarity_weights,fixed_cost,card_count,
  guaranteed_new_cards,guaranteed_duplicate_cards,duplicate_chance,
  bonus_copy_chance,food_min,food_max,fusion_cell_chance,coins_min,coins_max,
  image_path,enabled,bonus_drops
) values (
  'variant_pack','Variant Pack',null,1,null,1000,0,
  0,0,0,0,10,25,3,0,0,
  null,true,'[]'::jsonb
)
on conflict (key) do nothing;

select pg_notify('pgrst','reload schema');
commit;
