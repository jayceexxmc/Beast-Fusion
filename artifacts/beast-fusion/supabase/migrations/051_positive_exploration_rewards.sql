begin;

-- Amounts and the coin/food/card distribution stay unchanged. Former losses
-- become positive XP; bonus styles still use their own independent draw.
create or replace function public.bf_exploration_rewards(p_minutes integer) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
declare extra integer;food_bonus integer;
begin
 if p_minutes is null or p_minutes not between 1 and 10 then raise exception 'Exploration duration must be 1 to 10 minutes';end if;
 extra:=p_minutes-1;food_bonus:=extra/3;
 return jsonb_build_object('minutes',p_minutes,
  'coins',jsonb_build_object('chance',28,'min',10+2*extra,'max',40+4*extra),
  'food',jsonb_build_object('chance',24,'min',1+food_bonus,'max',4+2*food_bonus),
  'xp_gain',jsonb_build_object('chance',34-extra,'min',20+2*extra,'max',50+4*extra),
  -- Compatibility for already-published readers of this JSON. Not a reward.
  'xp_loss',jsonb_build_object('chance',0,'min',0,'max',0),
  'card',jsonb_build_object('chance',14+extra,'amount',1),
  'cosmetic',jsonb_build_object('chance',(25+3*extra)::numeric/2,'amount',1));
end $$;
revoke all on function public.bf_exploration_rewards(integer) from public,anon;
grant execute on function public.bf_exploration_rewards(integer) to authenticated,service_role;

-- Patch the current inner resolver, not the later Cleaning/Breeding wrapper.
-- Fail atomically if a different implementation is present.
do $patch$
declare body text;old text;
begin
 body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
 old:=$old$    elsif roll<(odds#>>'{coins,chance}')::integer+(odds#>>'{food,chance}')::integer+(odds#>>'{xp_gain,chance}')::integer+(odds#>>'{xp_loss,chance}')::integer then
     delta:=-(public.bf_random_int((odds#>>'{xp_loss,max}')::integer-(odds#>>'{xp_loss,min}')::integer+1)+(odds#>>'{xp_loss,min}')::integer);event:=jsonb_build_object('kind','xp','message','Your companion got lost and lost some card XP.');
$old$;
 if position(old in body)=0 then raise exception 'Unexpected current exploration XP-loss implementation';end if;
 execute replace(body,old,'');

 body:=pg_get_functiondef('public.bf_explore_cosmetic(uuid,uuid)'::regprocedure);
 if position('if public.bf_random_int(100)>=' in body)=0
  or position($old$#>>'{cosmetic,chance}')::integer then$old$ in body)=0 then
  raise exception 'Unexpected current exploration cosmetic implementation';
 end if;
 -- Integer draw 0..999 gives exact half-percent rates, with no rounding.
 body:=replace(body,'if public.bf_random_int(100)>=','if public.bf_random_int(1000)>=10*');
 body:=replace(body,$old$#>>'{cosmetic,chance}')::integer then$old$,$new$#>>'{cosmetic,chance}')::numeric then$new$);
 execute body;
end $patch$;

notify pgrst,'reload schema';
commit;
