begin;

-- New Mythic quotes use 500 food. Existing prepared or started breeding tasks
-- keep the food_required value they already stored.
alter table public.bf_care_breeding
  drop constraint if exists bf_care_breeding_food_required_check;
alter table public.bf_care_breeding
  add constraint bf_care_breeding_food_required_check
  check (food_required between 3 and 500);

create or replace function public.bf_care_activity_odds()
returns jsonb
language sql
immutable
set search_path=public,pg_temp
as $$
  select jsonb_build_object(
    'cleaning',jsonb_build_object('cooldown_seconds',3600,'account_xp',25,'animal_xp',10,
      'coins',jsonb_build_object('chance',90,'min',25,'max',100),
      'fusion_cell',jsonb_build_object('chance',5,'amount',1),
      'extra_xp',jsonb_build_object('chance',5,'account_xp',50,'animal_xp',50)),
    'breeding',jsonb_build_object(
      'hours',6,'food_min',3,'food_max',15,'max_total_food',500,
      'mythic_food_required',500,'mythic_duplicate_min',1,'mythic_duplicate_max',4,
      'rarity_food_bonus',jsonb_build_object(
        'common',0,'uncommon',0,'rare',5,'epic',10,'legendary',15),
      'food_cost_percentage',100.0/13,'guaranteed_duplicates',1,
      'duplicate_per_food_percentage',33,'variant_token_per_food_percentage',1,
      'independent_rolls',true,'animals_only',true,
      'mythic_reward_rarity_odds','[]'::jsonb)
  )
$$;

-- Change only new Mythic quotes and Mythic copy generation. The independent
-- 1% Variant Token roll per food remains active for every rarity.
do $mythic_breeding$
declare
  definition text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  old_quote text:=$old$lower(coalesce(c.rarity,''))='mythical' then 200$old$;
  new_quote text:=$new$lower(coalesce(c.rarity,''))='mythical' then 500$new$;
  old_roll_pattern text:=$pattern$for i in 1\.\.b\.food_required loop[[:space:]]+if public\.bf_random_int\(100\)<33 then duplicates:=duplicates\+1;end if;[[:space:]]+if public\.bf_random_int\(100\)<1 then tokens:=tokens\+1;end if;[[:space:]]+end loop;$pattern$;
  new_roll_block text:=$new$
    if lower(coalesce(c.rarity,''))='mythical' then
     duplicates:=public.bf_random_int(4)+1;
     for i in 1..b.food_required loop
      if public.bf_random_int(100)<1 then tokens:=tokens+1;end if;
     end loop;
    else
     for i in 1..b.food_required loop
      if public.bf_random_int(100)<33 then duplicates:=duplicates+1;end if;
      if public.bf_random_int(100)<1 then tokens:=tokens+1;end if;
     end loop;
    end if;$new$;
  new_roll_marker text:='duplicates:=public.bf_random_int(4)+1;';
  roll_matches integer;
begin
  if position(old_quote in definition)>0 then
    definition:=replace(definition,old_quote,new_quote);
  elsif position(new_quote in definition)=0 then
    raise exception 'Unexpected Mythic breeding quote; inspect before changing its food cost.';
  end if;

  select count(*) into roll_matches
  from regexp_matches(definition,old_roll_pattern,'g');
  if roll_matches=1 then
    definition:=regexp_replace(definition,old_roll_pattern,new_roll_block,'g');
  elsif roll_matches<>0 or position(new_roll_marker in definition)=0 then
    raise exception 'Unexpected breeding reward rolls; inspect before changing Mythic duplicate amounts.';
  end if;

  execute definition;
end
$mythic_breeding$;

notify pgrst,'reload schema';
commit;
