begin;

do $patch_variant_breeding$
declare
  definition text;
  old_cost text := $old_cost$case when lower(coalesce(c.rarity,''))='mythical' then 500
       when lower(coalesce(c.rarity,''))='legendary' then 100
       else public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity) end$old_cost$;
  new_cost text := $new_cost$case when c.standalone_variant_id is not null then 500
       when lower(coalesce(c.rarity,''))='mythical' then 500
       when lower(coalesce(c.rarity,''))='legendary' then 100
       else public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity) end$new_cost$;
  old_duplicate_rule text := $old_duplicate_rule$if lower(coalesce(c.rarity,'')) in ('mythical','legendary') then$old_duplicate_rule$;
  new_duplicate_rule text := $new_duplicate_rule$if c.standalone_variant_id is not null or lower(coalesce(c.rarity,'')) in ('mythical','legendary') then$new_duplicate_rule$;
begin
  definition := pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);

  if position(new_cost in definition)=0 then
    if position(old_cost in definition)=0 then
      raise exception 'Could not find the current Care Den breeding cost rule';
    end if;
    definition := replace(definition,old_cost,new_cost);
  end if;

  if position(new_duplicate_rule in definition)=0 then
    if position(old_duplicate_rule in definition)=0 then
      raise exception 'Could not find the current Care Den duplicate reward rule';
    end if;
    definition := replace(definition,old_duplicate_rule,new_duplicate_rule);
  end if;

  execute definition;
end
$patch_variant_breeding$;

commit;
