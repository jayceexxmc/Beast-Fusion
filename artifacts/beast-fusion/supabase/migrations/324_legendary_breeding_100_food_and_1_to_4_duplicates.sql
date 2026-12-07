begin;

-- New Legendary quotes are fixed at 100 food. Existing prepared or started
-- breeding tasks retain their saved food_required value.
do $legendary_breeding$
declare
  action_definition text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  odds_definition text:=pg_get_functiondef('public.bf_care_activity_odds()'::regprocedure);
  old_quote text:=$old$case when lower(coalesce(c.rarity,''))='mythical' then 500
       else public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity) end$old$;
  new_quote text:=$new$case when lower(coalesce(c.rarity,''))='mythical' then 500
       when lower(coalesce(c.rarity,''))='legendary' then 100
       else public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity) end$new$;
  old_duplicate_condition text:=$old$if lower(coalesce(c.rarity,''))='mythical' then$old$;
  new_duplicate_condition text:=$new$if lower(coalesce(c.rarity,'')) in ('mythical','legendary') then$new$;
  old_odds_fields text:=$old$'mythic_food_required',500,'mythic_duplicate_min',1,'mythic_duplicate_max',4,$old$;
  new_odds_fields text:=$new$'mythic_food_required',500,'mythic_duplicate_min',1,'mythic_duplicate_max',4,
      'legendary_food_required',100,'legendary_duplicate_min',1,'legendary_duplicate_max',4,$new$;
  old_legendary_bonus text:=$old$'legendary',15)$old$;
  new_legendary_bonus text:=$new$'legendary',0)$new$;
  condition_matches integer;
begin
  if position(old_quote in action_definition)>0 then
    action_definition:=replace(action_definition,old_quote,new_quote);
  elsif position(new_quote in action_definition)=0 then
    raise exception 'Unexpected breeding quote; inspect before changing Legendary food cost.';
  end if;

  condition_matches:=
    (length(action_definition)-length(replace(action_definition,old_duplicate_condition,'')))
    / length(old_duplicate_condition);
  if condition_matches=1 then
    action_definition:=replace(action_definition,old_duplicate_condition,new_duplicate_condition);
  elsif condition_matches<>0 or position(new_duplicate_condition in action_definition)=0 then
    raise exception 'Unexpected breeding duplicate logic; inspect before changing Legendary rewards.';
  end if;

  if position(old_odds_fields in odds_definition)>0 then
    odds_definition:=replace(odds_definition,old_odds_fields,new_odds_fields);
  elsif position(new_odds_fields in odds_definition)=0 then
    raise exception 'Unexpected Care Den breeding odds; inspect before updating Legendary rules.';
  end if;

  if position(old_legendary_bonus in odds_definition)>0 then
    odds_definition:=replace(odds_definition,old_legendary_bonus,new_legendary_bonus);
  elsif position(new_legendary_bonus in odds_definition)=0 then
    raise exception 'Unexpected Legendary food surcharge; inspect before updating Care Den odds.';
  end if;

  execute action_definition;
  execute odds_definition;
end
$legendary_breeding$;

notify pgrst,'reload schema';
commit;
