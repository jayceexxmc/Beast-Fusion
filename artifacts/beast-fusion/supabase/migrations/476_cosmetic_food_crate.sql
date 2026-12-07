begin;

-- A cardless catalog crate is reserved for this dedicated cosmetic offering.
alter table public.bf_crate_types
  drop constraint if exists bf_crate_types_card_count_range;
alter table public.bf_crate_types
  add constraint bf_crate_types_card_count_range
  check (
    card_count between 0 and 20
    and (card_count > 0 or key = 'cosmetic')
  );

-- Keep the reusable catalog's configured random-cosmetic choice consistent
-- with the same non-exclusive pool used by this new crate.
do $patch_reward_options$
declare
  definition text := pg_get_functiondef('public.bf_crate_reward_options()'::regprocedure);
  old text;
  replacement text;
begin
  if position('random_nonexclusive' in definition) = 0 then
    old := $old$where c.enabled and c.key not in ('mythic_plus','unique')$old$;
    replacement := $new$where c.enabled and c.key not in ('mythic_plus','unique')
    union all
    select 'cosmetic','random_nonexclusive','Random non-exclusive cosmetic','Card cosmetics',null::text$new$;
    if position(old in definition) = 0 then
      raise exception 'Unexpected crate reward-options definition';
    end if;
    definition := replace(definition, old, replacement);
    execute definition;
  end if;
end
$patch_reward_options$;

-- Allow the fixed cosmetic crate to stay cardless in the admin catalog while
-- preventing it from being changed into an animal-card crate.
do $patch_admin_crate$
declare
  definition text := pg_get_functiondef('public.bf_admin_save_crate_before_dual_art_356(jsonb)'::regprocedure);
  old text;
  replacement text;
begin
  old := $old$v_cards not between 1 and 20$old$;
  replacement := $new$(v_cards not between 0 and 20 or (v_cards=0 and k<>'cosmetic'))$new$;
  if position(old in definition) > 0 then
    definition := replace(definition, old, replacement);
  elsif position('v_cards not between 0 and 20' in definition) = 0 then
    raise exception 'Unexpected admin crate card-count validation';
  end if;

  old := $old$if not(p_payload ? 'rarity_weights') or p_payload->'rarity_weights'='null'::jsonb then weights:=null;$old$;
  replacement := $new$if k='cosmetic' and (v_cards<>0 or v_new_count<>0 or v_duplicate_count<>0) then
    raise exception 'Cosmetic crates cannot include animal cards';
  end if;
  if not(p_payload ? 'rarity_weights') or p_payload->'rarity_weights'='null'::jsonb then weights:=null;$new$;
  if position(old in definition) = 0 then
    if position('Cosmetic crates cannot include animal cards' in definition) = 0 then
      raise exception 'Unexpected admin crate rarity validation';
    end if;
  else
    definition := replace(definition, old, replacement);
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
  end if;

  return cfg || jsonb_build_object(
    'image_path',c.closed_image_path,
    'closed_image_path',c.closed_image_path,
    'open_image_path',c.open_image_path
  );
end
$$;

-- A dedicated zero-card crate uses the existing sealed inventory, purchase,
-- opening receipt, food reward and trading paths.
insert into public.bf_crate_types(
  key,name,element,cost_multiplier,rarity_weights,fixed_cost,card_count,
  guaranteed_new_cards,guaranteed_duplicate_cards,duplicate_chance,
  bonus_copy_chance,food_min,food_max,fusion_cell_chance,coins_min,coins_max,
  image_path,enabled,bonus_drops
) values (
  'cosmetic','Cosmetic Crate',null,1,null,2000,0,
  0,0,0,0,10,25,0,0,0,
  null,true,
  '[{"kind":"cosmetic","key":"random_nonexclusive","label":"Random non-exclusive cosmetic","quantity":1,"chance_basis_points":10000}]'::jsonb
)
on conflict (key) do nothing;

do $patch_random_cosmetic_grant$
declare
  definition text := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
  old text;
  replacement text;
begin
  if position('random_nonexclusive' in definition) > 0 then
    return;
  end if;

  old := $old$animal public.bf_animal_catalog;owned_card public.cards;variant public.bf_card_variants;$old$;
  replacement := $new$animal public.bf_animal_catalog;owned_card public.cards;variant public.bf_card_variants;
  cosmetic public.bf_cosmetic_catalog;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected crate bonus-drop variables';
  end if;
  definition := replace(definition, old, replacement);

  old := $old$  elsif kind='cosmetic' then
   item_kind:=split_part(item_key,':',1);item_key_value:=split_part(item_key,':',2);
   if exists(select 1 from public.bf_cosmetic_catalog c where c.kind=item_kind and c.key=item_key_value) then
    for i in 1..quantity loop
     insert into public.bf_cosmetic_items(user_id,key,kind,source_crate_opening)
      values(new.user_id,item_key_value,item_kind,new.id);
    end loop;
    granted:=quantity;status:='granted';
   end if;$old$;
  replacement := $new$  elsif kind='cosmetic' then
   if item_key='random_nonexclusive' then
    select * into cosmetic
    from public.bf_cosmetic_catalog
    where not exclusive and key not in ('outline-black','outline-white')
    order by gen_random_uuid()
    limit 1;
    if not found then raise exception 'No eligible non-exclusive cosmetics are available'; end if;
    item_kind:=cosmetic.kind;
    item_key_value:=cosmetic.key;
    item_key:=item_kind||':'||item_key_value;
    label:=cosmetic.name;
   else
    item_kind:=split_part(item_key,':',1);
    item_key_value:=split_part(item_key,':',2);
   end if;
   if exists(select 1 from public.bf_cosmetic_catalog c where c.kind=item_kind and c.key=item_key_value) then
    for i in 1..quantity loop
     insert into public.bf_cosmetic_items(user_id,key,kind,source_crate_opening)
      values(new.user_id,item_key_value,item_kind,new.id);
    end loop;
    granted:=quantity;status:='granted';
   end if;$new$;
  if position(old in definition) = 0 then
    raise exception 'Unexpected crate cosmetic reward implementation';
  end if;
  execute replace(definition, old, replacement);
end
$patch_random_cosmetic_grant$;

notify pgrst,'reload schema';
commit;
