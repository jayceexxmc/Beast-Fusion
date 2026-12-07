begin;

-- Keep hunger loss per companion and carry partial elapsed hours forward, but
-- apply the requested 10-point reduction every hour instead of every two.
do $care_tick$
declare
 definition text:=pg_get_functiondef('public.bf_care_tick()'::regprocedure);
 old_clock text:='floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/7200)';
 new_clock text:='floor(extract(epoch from(clock_timestamp()-p.hunger_updated_at))/3600)';
 old_step text:='p.hunger_updated_at+(hours*interval ''2 hours'')';
 new_step text:='p.hunger_updated_at+(hours*interval ''1 hour'')';
begin
 if position(old_clock in definition)>0 and position(old_step in definition)>0 then
  execute replace(replace(definition,old_clock,new_clock),old_step,new_step);
 elsif position(new_clock in definition)>0 and position(new_step in definition)>0 then
  null;
 else
  raise exception 'Care Den hunger implementation changed; inspect the current tick before applying this migration.';
 end if;
end $care_tick$;

-- Exploration card drops become a fixed 5% overall chance, independent of
-- trip length. Keep the 5% injury chance and existing coin/food odds; put the
-- remaining safe-trip probability into XP so the outcome table still sums to
-- 100%. Tier-specific card quantities remain unchanged.
do $exploration_odds$
declare
 definition text:=pg_get_functiondef('public.bf_exploration_rewards(integer)'::regprocedure);
 old_declaration text:='declare extra integer;chance_extra integer;food_bonus integer;safe_trip numeric:=0.95;style_chance numeric;';
 new_declaration text:='declare extra integer;food_bonus integer;safe_trip numeric:=0.95;style_chance numeric;';
 old_assignment text:='extra:=p_minutes-1;chance_extra:=least(extra,29);food_bonus:=extra/3;';
 new_assignment text:='extra:=p_minutes-1;food_bonus:=extra/3;';
 old_xp text:='jsonb_build_object(''chance'',(34-chance_extra)*safe_trip,''min'',20+2*extra,''max'',50+4*extra)';
 new_xp text:='jsonb_build_object(''chance'',90-(28+24)*safe_trip,''min'',20+2*extra,''max'',50+4*extra)';
 old_card text:='jsonb_build_object(''chance'',(14+chance_extra)*safe_trip,''amount'',1)';
 new_card text:='jsonb_build_object(''chance'',5,''amount'',1)';
begin
 if position(old_declaration in definition)>0
  and position(old_assignment in definition)>0
  and position(old_xp in definition)>0
  and position(old_card in definition)>0 then
  definition:=replace(definition,old_declaration,new_declaration);
  definition:=replace(definition,old_assignment,new_assignment);
  definition:=replace(definition,old_xp,new_xp);
  definition:=replace(definition,old_card,new_card);
  execute definition;
 elsif position(new_xp in definition)>0 and position(new_card in definition)>0 then
  null;
 else
  raise exception 'Exploration reward odds changed; inspect the current reward function before applying this migration.';
 end if;
end $exploration_odds$;

notify pgrst,'reload schema';
commit;
