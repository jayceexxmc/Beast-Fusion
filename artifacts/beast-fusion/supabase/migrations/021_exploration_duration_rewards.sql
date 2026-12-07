begin;

-- One authoritative table of odds, also returned to the Care Den UI.
create or replace function public.bf_exploration_rewards(p_minutes integer) returns jsonb
language plpgsql immutable set search_path=public,pg_temp as $$
declare extra integer;food_bonus integer;
begin
 if p_minutes is null or p_minutes not between 1 and 10 then raise exception 'Exploration duration must be 1 to 10 minutes';end if;
 extra:=p_minutes-1;food_bonus:=extra/3;
 return jsonb_build_object('minutes',p_minutes,
  'coins',jsonb_build_object('chance',28,'min',10+2*extra,'max',40+4*extra),
  'food',jsonb_build_object('chance',24,'min',1+food_bonus,'max',4+2*food_bonus),
  'xp_gain',jsonb_build_object('chance',22,'min',20+2*extra,'max',50+4*extra),
  'xp_loss',jsonb_build_object('chance',12-extra,'min',10,'max',25),
  'card',jsonb_build_object('chance',14+extra,'amount',1),
  'cosmetic',jsonb_build_object('chance',25+3*extra,'amount',1));
end $$;
revoke all on function public.bf_exploration_rewards(integer) from public,anon;
grant execute on function public.bf_exploration_rewards(integer) to authenticated,service_role;

-- Preserve receipts, profile locks, batching, XP caps, and ownership checks.
do $patch$
declare body text;pair record;
begin
 select pg_get_functiondef('public.bf_care_action(text,jsonb)'::regprocedure) into body;
 for pair in select * from (values
  ($old$event jsonb;delta integer:=0;$old$,$new$event jsonb;odds jsonb;delta integer:=0;$new$),
  ($old$roll:=public.bf_random_int(100);$old$,$new$minutes:=(a.exploration->>'minutes')::integer;
    odds:=public.bf_exploration_rewards(minutes);
    roll:=public.bf_random_int(100);$new$),
  ($old$if roll<28 then$old$,$new$if roll<(odds#>>'{coins,chance}')::integer then$new$),
  ($old$amount:=public.bf_random_int(31)+10;$old$,$new$amount:=public.bf_random_int((odds#>>'{coins,max}')::integer-(odds#>>'{coins,min}')::integer+1)+(odds#>>'{coins,min}')::integer;$new$),
  ($old$elsif roll<52 then$old$,$new$elsif roll<(odds#>>'{coins,chance}')::integer+(odds#>>'{food,chance}')::integer then$new$),
  ($old$amount:=public.bf_random_int(4)+1;$old$,$new$amount:=public.bf_random_int((odds#>>'{food,max}')::integer-(odds#>>'{food,min}')::integer+1)+(odds#>>'{food,min}')::integer;$new$),
  ($old$elsif roll<74 then$old$,$new$elsif roll<(odds#>>'{coins,chance}')::integer+(odds#>>'{food,chance}')::integer+(odds#>>'{xp_gain,chance}')::integer then$new$),
  ($old$delta:=public.bf_random_int(31)+20;$old$,$new$delta:=public.bf_random_int((odds#>>'{xp_gain,max}')::integer-(odds#>>'{xp_gain,min}')::integer+1)+(odds#>>'{xp_gain,min}')::integer;$new$),
  ($old$elsif roll<86 then$old$,$new$elsif roll<(odds#>>'{coins,chance}')::integer+(odds#>>'{food,chance}')::integer+(odds#>>'{xp_gain,chance}')::integer+(odds#>>'{xp_loss,chance}')::integer then$new$),
  ($old$delta:=-(public.bf_random_int(16)+10);$old$,$new$delta:=-(public.bf_random_int((odds#>>'{xp_loss,max}')::integer-(odds#>>'{xp_loss,min}')::integer+1)+(odds#>>'{xp_loss,min}')::integer);$new$)
 ) as patches(old,new) loop
  if position(pair.old in body)=0 then raise exception 'Unexpected care implementation for duration rewards: %',pair.old;end if;
  body:=replace(body,pair.old,pair.new);
 end loop;
 execute body;

 select pg_get_functiondef('public.bf_care_state()'::regprocedure) into body;
 if position($old$'exploration',a.exploration,'next_battle_at'$old$ in body)=0 then raise exception 'Unexpected care state implementation';end if;
 body:=replace(body,$old$'exploration',a.exploration,'next_battle_at'$old$,
  $new$'exploration',a.exploration,
  'exploration_rewards',case when a.exploration is null then null else public.bf_exploration_rewards((a.exploration->>'minutes')::integer) end,
  'exploration_reward_tiers',jsonb_build_array(public.bf_exploration_rewards(1),public.bf_exploration_rewards(5),public.bf_exploration_rewards(10)),
  'next_battle_at'$new$);
 execute body;

 select pg_get_functiondef('public.bf_explore_cosmetic(uuid,uuid)'::regprocedure) into body;
 if position('if public.bf_random_int(4)<>0 then return null;end if;' in body)=0 then raise exception 'Unexpected cosmetic reward implementation';end if;
 body:=replace(body,'if public.bf_random_int(4)<>0 then return null;end if;',
  $new$if public.bf_random_int(100)>=(public.bf_exploration_rewards(coalesce(
    (select (exploration->>'minutes')::integer from public.bf_care_active
      where user_id=p_user and exploration->>'id'=p_task::text),1))#>>'{cosmetic,chance}')::integer then return null;end if;$new$);
 execute body;
end $patch$;

commit;
