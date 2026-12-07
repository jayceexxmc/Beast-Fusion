begin;

alter table public.bf_crate_types
  add column if not exists bonus_drops jsonb not null default '[]'::jsonb;

alter table public.bf_crate_openings
  add column if not exists bonus_rewards jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.bf_crate_types'::regclass and conname='bf_crate_types_bonus_drops_array') then
    alter table public.bf_crate_types add constraint bf_crate_types_bonus_drops_array
      check (jsonb_typeof(bonus_drops)='array') not valid;
    alter table public.bf_crate_types validate constraint bf_crate_types_bonus_drops_array;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.bf_crate_openings'::regclass and conname='bf_crate_openings_bonus_rewards_array') then
    alter table public.bf_crate_openings add constraint bf_crate_openings_bonus_rewards_array
      check (jsonb_typeof(bonus_rewards)='array') not valid;
    alter table public.bf_crate_openings validate constraint bf_crate_openings_bonus_rewards_array;
  end if;
end
$$;

alter table public.bf_cosmetic_items
  add column if not exists source_crate_opening uuid;
alter table public.bf_cosmetic_items
  drop constraint if exists bf_cosmetic_items_source_check;
alter table public.bf_cosmetic_items
  add constraint bf_cosmetic_items_source_check
  check (num_nonnulls(source_exploration,source_adjustment,source_inbox,source_crate_opening)=1);

alter table public.bf_avatar_cosmetics
  add column if not exists source_crate_opening uuid;
alter table public.bf_avatar_cosmetics
  drop constraint if exists bf_avatar_cosmetics_source_check;
alter table public.bf_avatar_cosmetics
  add constraint bf_avatar_cosmetics_source_check
  check (source = any(array['level','legacy','admin','crate']));
alter table public.bf_avatar_cosmetics
  drop constraint if exists bf_avatar_cosmetics_check;
alter table public.bf_avatar_cosmetics
  add constraint bf_avatar_cosmetics_check
  check (
    (source='level' and source_level is not null and source_level>=5 and mod(source_level,5)=0
      and source_adjustment is null and source_crate_opening is null)
    or (source='legacy' and source_level is null and source_adjustment is null and source_crate_opening is null)
    or (source='admin' and source_level is null and source_adjustment is not null and source_crate_opening is null)
    or (source='crate' and source_level is null and source_adjustment is null and source_crate_opening is not null)
  );

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.bf_cosmetic_items'::regclass and conname='bf_cosmetic_items_source_crate_opening_fkey') then
    alter table public.bf_cosmetic_items add constraint bf_cosmetic_items_source_crate_opening_fkey
      foreign key (source_crate_opening) references public.bf_crate_openings(id)
      on delete cascade deferrable initially deferred;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.bf_avatar_cosmetics'::regclass and conname='bf_avatar_cosmetics_source_crate_opening_fkey') then
    alter table public.bf_avatar_cosmetics add constraint bf_avatar_cosmetics_source_crate_opening_fkey
      foreign key (source_crate_opening) references public.bf_crate_openings(id)
      on delete cascade deferrable initially deferred;
  end if;
end
$$;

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
    select 'catalog_card',a.id::text,a.name||' · '||a.rarity||' · Power '||a.power,'Creature cards',d.image_path
    from public.bf_crate_animal_pool a
    join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where nullif(btrim(d.image_path),'') is not null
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
    select 'avatar_cosmetic',a.cosmetic_type||':'||a.cosmetic_key,a.display_name,'Avatar cosmetics',a.image_path
    from public.bf_avatar_cosmetic_catalog a
    union all
    select 'username_effect',e.key,e.name,'Username cosmetics',null::text
    from public.bf_ranked_effects e
    union all
    select 'crate',c.key,c.name,'Unopened crates',c.image_path
    from public.bf_crate_types c
    where c.enabled and c.key not in ('mythic_plus','unique')
  )
  select coalesce(jsonb_agg(
    jsonb_build_object('kind',kind,'key',item_key,'label',label,'category',category,'image_path',image_path)
    order by category,label
  ),'[]'::jsonb)
  from options
$function$;

revoke all on function public.bf_crate_reward_options() from public,anon,authenticated;

create or replace function public.bf_admin_crate_catalog()
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare items jsonb;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('offer',public.bf_crate_config(c.key))
  order by (c.key='mythic_plus'),c.name,c.key),'[]'::jsonb) into items from public.bf_crate_types c;
 return jsonb_build_object('crates',items,'reward_options',public.bf_crate_reward_options());
end
$function$;

create or replace function public.bf_admin_save_crate(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
 uid uuid:=auth.uid();k text;v_name text;v_image text;v_element text;weights integer[];existing public.bf_crate_types;is_new boolean;
 v_cost integer;v_cards integer;v_new_count integer;v_duplicate_count integer;v_duplicate_chance integer;v_bonus_chance integer;
 v_food_min integer;v_food_max integer;v_cell_chance integer;v_coins_min integer;v_coins_max integer;v_enabled boolean;cols integer;
 options jsonb;raw_drops jsonb;drops jsonb:='[]'::jsonb;entry jsonb;normalized_entry jsonb;item_option jsonb;
 item_kind text;item_key text;item_quantity integer;chance_bp integer;duplicate_drop boolean;
begin
 if uid is null or not public.bf_is_admin() then raise exception 'Administrator access required';end if;
 perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation',0));
 if jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid crate settings';end if;
 k:=nullif(p_payload->>'key','');v_name:=btrim(coalesce(p_payload->>'name',''));v_image:=nullif(p_payload->>'image_path','');v_element:=nullif(p_payload->>'element','');
 if k is null then k:='custom_'||replace(gen_random_uuid()::text,'-','');end if;
 select * into existing from public.bf_crate_types where key=k for update;
 is_new:=existing.key is null;
 if is_new and k!~'^custom_[0-9a-f]{32}$' then raise exception 'Invalid crate key';end if;
 if length(v_name) not between 2 and 64 then raise exception 'Give the crate a name from 2 to 64 characters';end if;
 if v_element not in('Air','Water','Earth') and v_element is not null then raise exception 'Choose all elements, Air, Water, or Earth';end if;
 if v_image is not null and (v_image!~'^catalog/[A-Za-z0-9_.-]+$' or not exists(
  select 1 from storage.objects where bucket_id='catalog-art' and storage.objects.name=v_image
   and metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
   and (metadata->>'size')::bigint between 1 and 8388608)) then
  raise exception 'Upload valid administrator artwork to catalog-art first (PNG, JPEG, or WebP, maximum 8 MB)';
 end if;
 v_cost:=(p_payload->>'cost')::integer;v_cards:=(p_payload->>'card_count')::integer;
 v_new_count:=(p_payload->>'guaranteed_new_cards')::integer;v_duplicate_count:=(p_payload->>'guaranteed_duplicate_cards')::integer;
 v_duplicate_chance:=(p_payload->>'duplicate_chance')::integer;v_bonus_chance:=(p_payload->>'bonus_copy_chance')::integer;
 v_food_min:=(p_payload->>'food_min')::integer;v_food_max:=(p_payload->>'food_max')::integer;
 v_cell_chance:=(p_payload->>'fusion_cell_chance')::integer;v_coins_min:=(p_payload->>'coins_min')::integer;v_coins_max:=(p_payload->>'coins_max')::integer;
 v_enabled:=(p_payload->>'enabled')::boolean;
 if v_cost not between 1 and 1000000 or v_cards not between 1 and 20 or v_new_count not between 0 and 20 or v_duplicate_count not between 0 and 20
   or v_new_count+v_duplicate_count>v_cards or v_duplicate_chance not between 0 and 100 or v_bonus_chance not between 0 and 100
   or v_food_min not between 0 and 100000 or v_food_max not between v_food_min and 100000
   or v_cell_chance not between 0 and 100 or v_coins_min not between 0 and 1000000 or v_coins_max not between v_coins_min and 1000000
   or v_enabled is null then raise exception 'Check crate prices, counts, and reward amounts';end if;
 if not(p_payload ? 'rarity_weights') or p_payload->'rarity_weights'='null'::jsonb then weights:=null;
 else
  if jsonb_typeof(p_payload->'rarity_weights')<>'array' or jsonb_array_length(p_payload->'rarity_weights')<>6 then raise exception 'Choose six rarity weights or use the natural catalog mix';end if;
  select array_agg(x::integer order by ord),sum(x::integer) into weights,cols from
   jsonb_array_elements_text(p_payload->'rarity_weights') with ordinality a(x,ord);
  if cols<>10000 or array_position(weights,null) is not null or exists(select 1 from unnest(weights) x where x<0 or x>10000) then raise exception 'Rarity weights must total 100.00%%';end if;
 end if;

 if p_payload ? 'bonus_drops' then
  raw_drops:=p_payload->'bonus_drops';
  if jsonb_typeof(raw_drops)<>'array' or jsonb_array_length(raw_drops)>50 then raise exception 'Add no more than 50 independent bonus drops';end if;
  options:=public.bf_crate_reward_options();
  for entry in select value from jsonb_array_elements(raw_drops) as rows(value) loop
   if jsonb_typeof(entry)<>'object' or entry-ARRAY['kind','key','quantity','chance_basis_points']<>'{}'::jsonb then
    raise exception 'Each bonus drop needs a kind, item, quantity, and chance';
   end if;
   item_kind:=nullif(entry->>'kind','');item_key:=nullif(entry->>'key','');
   item_quantity:=(entry->>'quantity')::integer;chance_bp:=(entry->>'chance_basis_points')::integer;
   if item_kind is null or item_key is null or item_quantity is null or chance_bp not between 1 and 10000 then
    raise exception 'Bonus drop chance must be between 0.01%% and 100%% and quantity must be positive';
   end if;
   select value into item_option from jsonb_array_elements(options) as choices(value)
    where value->>'kind'=item_kind and value->>'key'=item_key;
   if item_option is null then raise exception 'A selected bonus item is no longer available in the catalog';end if;
   if k='fusion' and (
     (item_kind='catalog_card' and exists(select 1 from public.bf_animal_catalog a where a.id=item_key::uuid and lower(a.rarity) in('mythic','mythical')))
     or (item_kind in('variant','standalone_variant_card') and lower(coalesce(public.bf_variant_effective_stats(item_key::uuid)->>'rarity','')) in('mythic','mythical'))
   ) then raise exception 'Mythical cards cannot be added as Fusion Crate bonus drops';end if;
   if item_kind='resource' then
    if item_quantity>(case item_key when 'coins' then 1000000 when 'account_xp' then 1000000 when 'pet_xp' then 1000000 when 'coin_shields' then 1000 else 100000 end) then
     raise exception 'Resource quantities are too large';
    end if;
   elsif item_kind in('catalog_card') then
    if item_quantity>99 then raise exception 'Card bonus quantity cannot exceed the 99-copy limit';end if;
   elsif item_kind='crate' then
    if item_quantity>99 then raise exception 'Crate bonus quantity cannot exceed 99';end if;
   elsif item_kind='cosmetic' then
    if item_quantity>99 then raise exception 'Cosmetic bonus quantity cannot exceed 99';end if;
   elsif item_quantity<>1 then
    raise exception 'Select unique cosmetics, variants, and standalone variant cards one at a time';
   end if;
   select exists(select 1 from jsonb_array_elements(drops) as saved(value)
     where saved.value->>'kind'=item_kind and saved.value->>'key'=item_key) into duplicate_drop;
   if duplicate_drop then raise exception 'Each bonus item can only be listed once per crate';end if;
   normalized_entry:=jsonb_build_object(
    'kind',item_kind,'key',item_key,'label',item_option->>'label',
    'quantity',item_quantity,'chance_basis_points',chance_bp);
   drops:=drops||jsonb_build_array(normalized_entry);
  end loop;
 else
  drops:=coalesce(existing.bonus_drops,'[]'::jsonb);
 end if;

 if exists (
  with recursive crate_configs(crate_key,bonus_drops) as (
   select c.key,case when c.key=k then drops else c.bonus_drops end
    from public.bf_crate_types c where c.key<>k
   union all select k,drops
  ), edges(source_key,target_key) as (
   select c.crate_key,d.value->>'key' from crate_configs c
    cross join lateral jsonb_array_elements(c.bonus_drops) d(value)
    where d.value->>'kind'='crate'
  ), walk(node,path,cycle) as (
   select e.target_key,array[k,e.target_key],e.target_key=k from edges e where e.source_key=k
   union all
   select e.target_key,w.path||e.target_key,e.target_key=any(w.path)
    from walk w join edges e on e.source_key=w.node
    where not w.cycle and cardinality(w.path)<100
  )
  select 1 from walk where cycle
 ) then raise exception 'Crate rewards cannot create a chain that returns to the same crate';end if;

 if exists(select 1 from public.bf_crate_types as other_crate where lower(other_crate.name)=lower(v_name) and other_crate.key<>k) then raise exception 'Another crate already uses this name';end if;
 if is_new then
  insert into public.bf_crate_types(key,name,element,cost_multiplier,rarity_weights,fixed_cost,card_count,guaranteed_new_cards,guaranteed_duplicate_cards,duplicate_chance,bonus_copy_chance,food_min,food_max,fusion_cell_chance,coins_min,coins_max,image_path,enabled,bonus_drops)
  values(k,v_name,v_element,1,weights,v_cost,v_cards,v_new_count,v_duplicate_count,v_duplicate_chance,v_bonus_chance,v_food_min,v_food_max,v_cell_chance,v_coins_min,v_coins_max,v_image,v_enabled,drops);
 else
  update public.bf_crate_types as crate set name=v_name,element=v_element,rarity_weights=weights,fixed_cost=v_cost,card_count=v_cards,
   guaranteed_new_cards=v_new_count,guaranteed_duplicate_cards=v_duplicate_count,duplicate_chance=v_duplicate_chance,
   bonus_copy_chance=v_bonus_chance,food_min=v_food_min,food_max=v_food_max,fusion_cell_chance=v_cell_chance,
   coins_min=v_coins_min,coins_max=v_coins_max,image_path=v_image,enabled=v_enabled,bonus_drops=drops where crate.key=k;
 end if;
 return public.bf_admin_crate_catalog();
end
$function$;

do $$
declare body text;anchor text:='''image_path'', c.image_path,';
begin
 body:=pg_get_functiondef('public.bf_crate_config(text)'::regprocedure);
 if position('''bonus_drops'',coalesce(c.bonus_drops' in body)=0 then
  if position(anchor in body)=0 then raise exception 'Could not locate the current crate config image field';end if;
  body:=replace(body,anchor,anchor||chr(10)||'    ''bonus_drops'',coalesce(c.bonus_drops,''[]''::jsonb),');
  execute body;
 end if;
end
$$;

create or replace function public.bf_crate_bonus_item_drops()
returns trigger
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
 cfg public.bf_crate_types;drop_entry jsonb;kind text;item_key text;label text;
 quantity integer;chance_bp integer;roll_index integer:=0;granted integer;status text;
 item_kind text;item_id uuid;item_key_value text;i integer;
 animal public.bf_animal_catalog;owned_card public.cards;variant public.bf_card_variants;
 pet_card uuid;rows_changed integer;new_level integer;coin_event_key text;
begin
 new.bonus_rewards:='[]'::jsonb;
 select * into cfg from public.bf_crate_types where key=new.crate_key;
 if not found or coalesce(jsonb_typeof(cfg.bonus_drops),'array')<>'array' then return new;end if;
 for drop_entry in select value from jsonb_array_elements(cfg.bonus_drops) as drops(value) loop
  roll_index:=roll_index+1;
  kind:=drop_entry->>'kind';item_key:=drop_entry->>'key';label:=coalesce(drop_entry->>'label',item_key);
  quantity:=(drop_entry->>'quantity')::integer;chance_bp:=(drop_entry->>'chance_basis_points')::integer;
  if chance_bp is null or chance_bp<1 or chance_bp>10000 or public.bf_random_int(10000)>=chance_bp then continue;end if;
  granted:=0;status:='unavailable';

  if kind='resource' then
   if item_key='coins' then
    perform public.bf_credit_coins(new.user_id,'crate-bonus:'||new.id::text||':'||roll_index::text,'crate',quantity,
     jsonb_build_object('crate_key',new.crate_key,'opening_id',new.id,'bonus_item',item_key));
    granted:=quantity;status:='granted';
   elsif item_key in('food','fusion_cells','pet_pills') then
    insert into public.bf_care_wallets(user_id) values(new.user_id) on conflict(user_id) do nothing;
    update public.bf_care_wallets set
      food=food+case when item_key='food' then quantity else 0 end,
      fusion_cells=fusion_cells+case when item_key='fusion_cells' then quantity else 0 end,
      pet_pills=pet_pills+case when item_key='pet_pills' then quantity else 0 end
     where user_id=new.user_id;
    granted:=quantity;status:='granted';
   elsif item_key='coin_shields' then
    perform public.bf_coin_shield_record(new.user_id,'crate-bonus:'||new.id::text||':'||roll_index::text,
     'crate_opening',quantity,jsonb_build_object('crate_key',new.crate_key,'opening_id',new.id,'bonus_item',item_key));
    granted:=quantity;status:='granted';
   elsif item_key='account_xp' then
    update public.profiles set total_xp=total_xp+quantity,level=public.level_for_xp(total_xp+quantity)
     where id=new.user_id returning level into new_level;
    if found then granted:=quantity;status:='granted';end if;
   elsif item_key='pet_xp' then
    select card_id into pet_card from public.bf_care_active where user_id=new.user_id;
    if pet_card is not null then
     update public.bf_companions set xp=xp+quantity where user_id=new.user_id and card_id=pet_card;
     get diagnostics rows_changed=row_count;
     if rows_changed>0 then granted:=quantity;status:='granted';end if;
    else status:='no_active_pet';end if;
   elsif item_key='variant_tokens' then
    insert into public.bf_ranked_inventory(user_id) values(new.user_id) on conflict(user_id) do nothing;
    update public.bf_ranked_inventory set variant_tokens=variant_tokens+quantity where user_id=new.user_id;
    granted:=quantity;status:='granted';
   end if;
  elsif kind='crate' then
   if item_key<>new.crate_key and exists(select 1 from public.bf_crate_types where key=item_key and enabled) then
    insert into public.bf_crate_inventory(user_id,crate_key,quantity) values(new.user_id,item_key,quantity)
    on conflict(user_id,crate_key) do update set quantity=public.bf_crate_inventory.quantity+excluded.quantity,updated_at=clock_timestamp();
    granted:=quantity;status:='granted';
   end if;
  elsif kind='catalog_card' then
   select * into animal from public.bf_crate_animal_pool a
    where a.id=item_key::uuid and exists(select 1 from public.bf_shared_defaults d
      where d.identity='animal:'||a.id::text and nullif(btrim(d.image_path),'') is not null);
   if found then
    if new.crate_key='fusion' and lower(animal.rarity) in('mythic','mythical') then
     status:='not_allowed';
    else
    perform pg_advisory_xact_lock(hashtextextended('crate-card:'||new.user_id::text||':'||animal.id::text,0));
    select * into owned_card from public.cards where owner_id=new.user_id and source_catalog_id=animal.id for update;
    if found then
     granted:=least(quantity,99-owned_card.copies);
     if granted>0 then update public.cards set copies=copies+granted where id=owned_card.id;status:='granted';
     else status:='copy_limit';end if;
    else
     granted:=least(quantity,99);
     insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description,copies)
     values(new.user_id,left(animal.name,40),animal.element,animal.power,'Animal',animal.rarity,animal.id,animal.species,animal.art_seed,
      'An animal found in a crate. Rarity is cosmetic; Power never scales with rarity or level.',granted);
     status:='granted';
    end if;
    end if;
   end if;
  elsif kind='standalone_variant_card' then
   select * into variant from public.bf_card_variants v where v.id=item_key::uuid and v.active
    and v.standalone_stats is not null and public.bf_variant_stats_valid(v.standalone_stats)
    and v.image_path is not null and v.raid_event_id is null and v.room_raid_template_id is null and not v.ranked_prize;
   if found then
    perform pg_advisory_xact_lock(hashtextextended('crate-variant-card:'||new.user_id::text||':'||variant.id::text,0));
    if new.crate_key='fusion' and lower(coalesce(public.bf_variant_effective_stats(variant.id)->>'rarity','')) in('mythic','mythical') then
     status:='not_allowed';
    elsif exists(select 1 from public.cards c where c.owner_id=new.user_id and c.standalone_variant_id=variant.id) then
     status:='already_owned';
    else
     perform public.bf_variant_make_card(new.user_id,variant.id,false);
     if exists(select 1 from public.cards c where c.owner_id=new.user_id and c.standalone_variant_id=variant.id) then granted:=1;status:='granted';end if;
    end if;
   end if;
  elsif kind='variant' then
   select v.id into item_id from public.bf_crate_variant_pool v
    where v.id=item_key::uuid and v.image_path is not null;
   if item_id is not null then
    if new.crate_key='fusion' and lower(coalesce(public.bf_variant_effective_stats(item_id)->>'rarity','')) in('mythic','mythical') then
     status:='not_allowed';
    else
     insert into public.bf_variant_ownership(user_id,variant_id) values(new.user_id,item_id) on conflict(user_id,variant_id) do nothing;
     get diagnostics rows_changed=row_count;
     if rows_changed>0 then granted:=1;status:='granted';else status:='already_owned';end if;
    end if;
   end if;
  elsif kind='cosmetic' then
   item_kind:=split_part(item_key,':',1);item_key_value:=split_part(item_key,':',2);
   if exists(select 1 from public.bf_cosmetic_catalog c where c.kind=item_kind and c.key=item_key_value) then
    for i in 1..quantity loop
     insert into public.bf_cosmetic_items(user_id,key,kind,source_crate_opening)
      values(new.user_id,item_key_value,item_kind,new.id);
    end loop;
    granted:=quantity;status:='granted';
   end if;
  elsif kind='avatar_cosmetic' then
   item_kind:=split_part(item_key,':',1);item_key_value:=split_part(item_key,':',2);
   if exists(select 1 from public.bf_avatar_cosmetic_catalog a where a.cosmetic_type=item_kind and a.cosmetic_key=item_key_value) then
    insert into public.bf_avatar_cosmetics(user_id,cosmetic_type,cosmetic_key,source,source_crate_opening)
     values(new.user_id,item_kind,item_key_value,'crate',new.id) on conflict(user_id,cosmetic_type,cosmetic_key) do nothing;
    get diagnostics rows_changed=row_count;
    if rows_changed>0 then granted:=1;status:='granted';else status:='already_owned';end if;
   end if;
  elsif kind='username_effect' then
   if exists(select 1 from public.bf_ranked_effects e where e.key=item_key) then
    insert into public.bf_ranked_effect_ownership(user_id,effect_key) values(new.user_id,item_key) on conflict(user_id,effect_key) do nothing;
    get diagnostics rows_changed=row_count;
    if rows_changed>0 then granted:=1;status:='granted';else status:='already_owned';end if;
   end if;
  end if;

  new.bonus_rewards:=new.bonus_rewards||jsonb_build_array(jsonb_build_object(
    'kind',kind,'key',item_key,'name',label,'quantity',granted,'requested_quantity',quantity,'status',status));
 end loop;
 return new;
end
$function$;

revoke all on function public.bf_crate_bonus_item_drops() from public,anon,authenticated;
drop trigger if exists bf_crate_bonus_item_drops on public.bf_crate_openings;
create trigger bf_crate_bonus_item_drops before insert on public.bf_crate_openings
for each row execute function public.bf_crate_bonus_item_drops();

do $$
declare body text;
begin
 body:=pg_get_functiondef('public.bf_crate_config(text)'::regprocedure);
 if position('''bonus_drops'',coalesce(c.bonus_drops' in body)=0 then
  raise exception 'Crate config did not retain configurable bonus drop odds';
 end if;
end
$$;

select pg_notify('pgrst','reload schema');
commit;
