begin;

create or replace function public.bf_exploration_rewards(p_minutes integer) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
declare extra integer;food_bonus integer;
begin
  if p_minutes is null or p_minutes not between 1 and 30 then
    raise exception 'Exploration duration must be 1 to 30 minutes';
  end if;
  extra:=p_minutes-1;
  food_bonus:=extra/3;
  return jsonb_build_object(
    'minutes',p_minutes,
    'coins',jsonb_build_object('chance',28,'min',10+2*extra,'max',40+4*extra),
    'food',jsonb_build_object('chance',24,'min',1+food_bonus,'max',4+2*food_bonus),
    'xp_gain',jsonb_build_object('chance',34-extra,'min',20+2*extra,'max',50+4*extra),
    -- Compatibility for existing readers; exploration never removes Care XP.
    'xp_loss',jsonb_build_object('chance',0,'min',0,'max',0),
    'card',jsonb_build_object('chance',14+extra,'amount',1),
    'cosmetic',jsonb_build_object('chance',(25+3*extra)::numeric/2,'amount',1)
  );
end $$;

revoke all on function public.bf_exploration_rewards(integer) from public,anon;
grant execute on function public.bf_exploration_rewards(integer) to authenticated,service_role;

-- The current activity pet is loaded into p before this duration roll. In the
-- multi-pet wrapper, that is the specific roster pet whose exploration starts.
do $patch$
declare body text;old_text text;new_text text;
begin
  body:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  old_text:='minutes:=public.bf_random_int(10)+1;';
  new_text:='minutes:=public.bf_random_int(case when p.level>=10 then 30 else 10 end)+1;';
  if position(old_text in body)=0 then
    raise exception 'Unexpected Care exploration duration implementation';
  end if;
  execute replace(body,old_text,new_text);
end $patch$;

-- Return only the reward tiers this pet can currently roll, and tell the
-- client the server-assigned duration range unlocked by its Care Den level.
do $patch$
declare body text;old_text text;new_text text;
begin
  body:=pg_get_functiondef('public.bf_care_state()'::regprocedure);

  old_text:='declare uid uuid:=auth.uid();a public.bf_care_active;s jsonb;';
  new_text:='declare uid uuid:=auth.uid();a public.bf_care_active;s jsonb;pet_level integer;';
  if position(old_text in body)=0 then raise exception 'Unexpected Care state declaration'; end if;
  body:=replace(body,old_text,new_text);

  old_text:='select * into a from public.bf_care_active where user_id=uid;';
  new_text:=$new$select * into a from public.bf_care_active where user_id=uid;
 select cp.level into pet_level from public.bf_companions cp where cp.user_id=uid and cp.card_id=a.card_id;$new$;
  if position(old_text in body)=0 then raise exception 'Unexpected Care state active-pet lookup'; end if;
  body:=replace(body,old_text,new_text);

  old_text:=$old$'pet_slot_count',coalesce(a.pet_slot_count,2),$old$;
  new_text:=$new$'pet_slot_count',coalesce(a.pet_slot_count,2),
  'exploration_duration_max',case when coalesce(pet_level,1)>=10 then 30 else 10 end,
  'exploration_reward_tiers',case when coalesce(pet_level,1)>=10 then jsonb_build_array(
    public.bf_exploration_rewards(1),public.bf_exploration_rewards(5),
    public.bf_exploration_rewards(10),public.bf_exploration_rewards(20),
    public.bf_exploration_rewards(30))
   else jsonb_build_array(public.bf_exploration_rewards(1),public.bf_exploration_rewards(5),
    public.bf_exploration_rewards(10)) end,$new$;
  if position(old_text in body)=0 then raise exception 'Unexpected Care state output shape'; end if;
  execute replace(body,old_text,new_text);
end $patch$;

-- Keep the public odds page aligned with the server rewards and explain that
-- the wider duration range is unlocked per pet at level 10.
do $patch$
declare body text;old_text text;new_text text;
begin
  body:=pg_get_functiondef('public.bf_reward_odds()'::regprocedure);
  old_text:=$old$return jsonb_set(result,'{crates}',crates,true);$old$;
  new_text:=$new$result:=jsonb_set(result,'{exploration}',jsonb_build_array(
    public.bf_exploration_rewards(1),public.bf_exploration_rewards(5),
    public.bf_exploration_rewards(10),public.bf_exploration_rewards(20),
    public.bf_exploration_rewards(30)),true);
 result:=jsonb_set(result,'{exploration_duration}',jsonb_build_object(
    'min',1,'max',10,'each_duration_percentage',10,
    'level_10_unlock',10,'level_10_max',30,
    'level_10_each_duration_percentage',round(100::numeric/30,2)),true);
 return jsonb_set(result,'{crates}',crates,true);$new$;
  if position(old_text in body)=0 then raise exception 'Unexpected reward odds wrapper'; end if;
  execute replace(body,old_text,new_text);
end $patch$;

notify pgrst,'reload schema';
commit;
