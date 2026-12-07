begin;
create function public.bf_breeding_food_bonus(p_rarity text) returns integer
language sql immutable set search_path=public,pg_temp as $$
 select case p_rarity when 'rare' then 5 when 'epic' then 10 when 'legendary' then 15 when 'mythical' then 20 else 0 end
$$;
alter table public.bf_care_breeding drop constraint bf_care_breeding_food_required_check;
alter table public.bf_care_breeding add constraint bf_care_breeding_food_required_check check(food_required between 3 and 35);
do $$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.bf_care_action(text,jsonb)'::regprocedure);
 old:='public.bf_random_int(13)+3) returning * into b;';
 if strpos(body,old)=0 then raise exception 'Unexpected breeding quote generator';end if;
 execute replace(body,old,'public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity)) returning * into b;');
 body:=pg_get_functiondef('public.bf_care_activity_odds()'::regprocedure);
 old:='''food_min'',3,''food_max'',15,';
 if strpos(body,old)=0 then raise exception 'Unexpected breeding odds definition';end if;
 execute replace(body,old,'''food_min'',3,''food_max'',15,''max_total_food'',35,''rarity_food_bonus'',jsonb_build_object(''common'',0,''uncommon'',0,''rare'',5,''epic'',10,''legendary'',15,''mythical'',20),');
end $$;
-- Persist existing prepared quotes and started tasks at their agreed costs.
-- Every food spent keeps the existing independent duplicate/token rolls.
notify pgrst,'reload schema';
commit;
