begin;

-- Mythic breeding now uses a fixed 200-food quote. Existing prepared quotes
-- remain untouched; their stored food_required value is still honored.
alter table public.bf_care_breeding
  drop constraint if exists bf_care_breeding_food_required_check;
alter table public.bf_care_breeding
  add constraint bf_care_breeding_food_required_check
  check (food_required between 3 and 200);

create or replace function public.bf_breeding_food_bonus(p_rarity text)
returns integer
language sql
immutable
set search_path=public,pg_temp
as $$
  select case lower(coalesce(p_rarity,''))
    when 'rare' then 5
    when 'epic' then 10
    when 'legendary' then 15
    else 0
  end
$$;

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
      'hours',6,'food_min',3,'food_max',15,'max_total_food',200,
      'mythic_food_required',200,
      'rarity_food_bonus',jsonb_build_object(
        'common',0,'uncommon',0,'rare',5,'epic',10,'legendary',15),
      'food_cost_percentage',100.0/13,'guaranteed_duplicates',1,
      'duplicate_per_food_percentage',33,'variant_token_per_food_percentage',1,
      'independent_rolls',true,'animals_only',true,
      'mythic_reward_rarity_odds','[]'::jsonb)
  )
$$;

-- Extend exploration through pet level 100 in ten-level steps. Durations are
-- inclusive and the last tier remains the maximum for levels above 100.
create or replace function public.bf_exploration_max_duration(p_level integer)
returns integer
language sql
immutable
set search_path=public,pg_temp
as $$
  select case
    when coalesce(p_level,1)>=100 then 480
    when coalesce(p_level,1)>=90 then 420
    when coalesce(p_level,1)>=80 then 360
    when coalesce(p_level,1)>=70 then 300
    when coalesce(p_level,1)>=60 then 240
    when coalesce(p_level,1)>=50 then 180
    when coalesce(p_level,1)>=40 then 120
    when coalesce(p_level,1)>=30 then 60
    when coalesce(p_level,1)>=10 then 30
    else 10
  end
$$;

create or replace function public.bf_exploration_trip_config(p_level integer,p_tier text)
returns jsonb
language plpgsql
immutable
set search_path=public,pg_temp
as $$
declare required_level integer;min_minutes integer;max_minutes integer;card_amount integer;
begin
  if p_tier is null or p_tier not in (
    'short','long','deep','level_40','level_50','level_60',
    'level_70','level_80','level_90','level_100'
  ) then
    raise exception 'Choose an available exploration length';
  end if;

  required_level:=case p_tier
    when 'long' then 10 when 'deep' then 30
    when 'level_40' then 40 when 'level_50' then 50
    when 'level_60' then 60 when 'level_70' then 70
    when 'level_80' then 80 when 'level_90' then 90
    when 'level_100' then 100 else 1 end;
  if coalesce(p_level,1)<required_level then
    raise exception 'Exploration tier % unlocks at pet level %',p_tier,required_level;
  end if;

  min_minutes:=case p_tier
    when 'long' then 10 when 'deep' then 30
    when 'level_40' then 60 when 'level_50' then 120
    when 'level_60' then 180 when 'level_70' then 240
    when 'level_80' then 300 when 'level_90' then 360
    when 'level_100' then 420 else 1 end;
  max_minutes:=case p_tier
    when 'long' then 30 when 'deep' then 60
    when 'level_40' then 120 when 'level_50' then 180
    when 'level_60' then 240 when 'level_70' then 300
    when 'level_80' then 360 when 'level_90' then 420
    when 'level_100' then 480 else 10 end;
  card_amount:=case p_tier when 'short' then 1 when 'long' then 2 else 3 end;

  return jsonb_build_object(
    'tier',p_tier,'min',min_minutes,'max',max_minutes,'card_amount',card_amount
  );
end
$$;

create or replace function public.bf_exploration_rewards(p_minutes integer)
returns jsonb
language plpgsql
immutable
set search_path=public,pg_temp
as $$
declare extra integer;food_bonus integer;safe_trip numeric:=0.95;style_chance numeric;
begin
  if p_minutes is null or p_minutes not between 1 and 480 then
    raise exception 'Exploration duration must be 1 to 480 minutes';
  end if;
  extra:=p_minutes-1;
  food_bonus:=extra/3;
  style_chance:=least(95,(25+3*extra)::numeric/2);
  return jsonb_build_object(
    'minutes',p_minutes,
    'coins',jsonb_build_object('chance',28*safe_trip,'min',10+2*extra,'max',40+4*extra),
    'food',jsonb_build_object('chance',24*safe_trip,'min',1+food_bonus,'max',4+2*food_bonus),
    'xp_gain',jsonb_build_object('chance',90-(28+24)*safe_trip,'min',20+2*extra,'max',50+4*extra),
    'xp_loss',jsonb_build_object('chance',0,'min',0,'max',0),
    'card',jsonb_build_object('chance',5,'amount',1),
    'injury',jsonb_build_object('chance',5,'recovery_hours',2,'heal_food',20),
    'cosmetic',jsonb_build_object('chance',style_chance,'marginal_chance',style_chance*safe_trip,'amount',1)
  );
end
$$;

create or replace function public.bf_exploration_reward_tiers(p_level integer)
returns jsonb
language sql
immutable
set search_path=public,pg_temp
as $$
  with tiers(tier,unlock_level,min_minutes,mid_minutes,max_minutes,tier_order) as (
    values
      ('short',1,1,5,10,1),
      ('long',10,10,20,30,2),
      ('deep',30,30,45,60,3),
      ('level_40',40,60,90,120,4),
      ('level_50',50,120,150,180,5),
      ('level_60',60,180,210,240,6),
      ('level_70',70,240,270,300,7),
      ('level_80',80,300,330,360,8),
      ('level_90',90,360,390,420,9),
      ('level_100',100,420,450,480,10)
  ),
  samples as (
    select t.tier,t.tier_order,d.sample_order,d.minutes
    from tiers t
    cross join lateral unnest(array[t.min_minutes,t.mid_minutes,t.max_minutes])
      with ordinality as d(minutes,sample_order)
    where coalesce(p_level,1)>=t.unlock_level
  )
  select coalesce(
    jsonb_agg(public.bf_exploration_trip_rewards(minutes,tier)
      order by tier_order,sample_order),
    '[]'::jsonb
  )
  from samples
$$;

-- New Mythic quotes cost 200 food and all Mythic copy rolls now duplicate the
-- selected Mythic. Keep the existing independent per-food copy/token rolls.
do $mythic_breeding$
declare
  definition text:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  old_quote text:=$old$values(uid,c.id,coalesce(c.shared_name,c.name),public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity)) returning * into b;$old$;
  new_quote text:=$new$values(uid,c.id,coalesce(c.shared_name,c.name),
      case when lower(coalesce(c.rarity,''))='mythical' then 200
       else public.bf_random_int(13)+3+public.bf_breeding_food_bonus(c.rarity) end) returning * into b;$new$;
  old_card_check text:=$old$if c.id is null then raise exception 'Choose an owned Animal card to breed';end if;$old$;
  new_card_check text:=$new$if c.id is null then raise exception 'Choose an owned Animal card to breed';end if;
   if c.copies>=99 then raise exception 'This card is already at its 99-copy limit';end if;$new$;
  old_mythic_condition text:=$old$if lower(coalesce(c.rarity,''))='mythical' then$old$;
  old_declaration text:='collection_xp integer:=0;';
  new_declaration text:='collection_xp integer:=0;duplicates_awarded integer:=0;';
  old_copy_update text:='update public.cards set copies=copies+duplicates where id=c.id returning * into c;';
  new_copy_update text:=$new$duplicates_awarded:=least(duplicates,greatest(0,99-c.copies));
   if duplicates_awarded>0 then
    update public.cards set copies=copies+duplicates_awarded where id=c.id returning * into c;
   end if;$new$;
  old_event_fields text:=$old$'card',to_jsonb(c),'duplicates',duplicates,'variant_tokens',tokens,$old$;
  new_event_fields text:=$new$'card',to_jsonb(c),'duplicates',duplicates_awarded,'variant_tokens',tokens,$new$;
  old_event_message text:=$old$'message','Breeding complete: '||duplicates||' duplicate(s) of '||b.card_name||' and '||tokens||' variant token(s).');$old$;
  new_event_message text:=$new$'message',case when duplicates_awarded=0
      then 'Breeding complete, but '||b.card_name||' is at its 99-copy limit; no duplicate was added. '||tokens||' variant token(s) earned.'
      else 'Breeding complete: '||duplicates_awarded||' duplicate(s) of '||b.card_name||' and '||tokens||' variant token(s).' end);$new$;
  condition_count integer;
begin
  if position(old_quote in definition)>0 then
    definition:=replace(definition,old_quote,new_quote);
  elsif position(new_quote in definition)=0 then
    raise exception 'Unexpected breeding quote generation; inspect before setting Mythic food cost.';
  end if;

  if position(old_card_check in definition)>0 then
    definition:=replace(definition,old_card_check,new_card_check);
  elsif position(new_card_check in definition)=0 then
    raise exception 'Unexpected breeding card validation; inspect before applying the copy limit.';
  end if;

  condition_count:=(length(definition)-length(replace(definition,old_mythic_condition,'')))
    /length(old_mythic_condition);
  if condition_count=2 then
    definition:=replace(definition,old_mythic_condition,'if false then');
  elsif condition_count<>0
    or position($marker$if false then
    for i in 1..duplicates loop$marker$ in definition)=0
    or position($marker$if false then
    event:=jsonb_build_object('kind','breeding','random_cards'$marker$ in definition)=0 then
    raise exception 'Unexpected Mythic breeding reward branches; inspect before changing card rewards.';
  end if;

  if position(old_declaration in definition)>0 then
    definition:=replace(definition,old_declaration,new_declaration);
  elsif position(new_declaration in definition)=0 then
    raise exception 'Unexpected breeding local variables; inspect before applying duplicate caps.';
  end if;
  if position(old_copy_update in definition)>0 then
    definition:=replace(definition,old_copy_update,new_copy_update);
  elsif position(new_copy_update in definition)=0 then
    raise exception 'Unexpected duplicate-copy update; inspect before applying duplicate caps.';
  end if;
  if position(old_event_fields in definition)>0 then
    definition:=replace(definition,old_event_fields,new_event_fields);
  elsif position(new_event_fields in definition)=0 then
    raise exception 'Unexpected breeding event fields; inspect before updating the duplicate receipt.';
  end if;
  if position(old_event_message in definition)>0 then
    definition:=replace(definition,old_event_message,new_event_message);
  elsif position(new_event_message in definition)=0 then
    raise exception 'Unexpected duplicate reward handling; inspect before applying Mythic duplicate policy.';
  end if;
  execute definition;
end
$mythic_breeding$;

-- Keep the care response's displayed maximum aligned with the active pet level.
do $care_state$
declare
  definition text:=pg_get_functiondef('public.bf_care_state()'::regprocedure);
  old_text text:=$old$'exploration_duration_max',case when coalesce(pet_level,1)>=30 then 60 when coalesce(pet_level,1)>=10 then 30 else 10 end,$old$;
  new_text text:=$new$'exploration_duration_max',public.bf_exploration_max_duration(coalesce(pet_level,1)),$new$;
begin
  if position(old_text in definition)>0 then
    execute replace(definition,old_text,new_text);
  elsif position(new_text in definition)=0 then
    raise exception 'Unexpected Care Den exploration maximum; inspect before updating its response.';
  end if;
end
$care_state$;

-- Public odds include all unlocked samples and every level-10 duration tier.
do $public_odds$
declare
  definition text:=pg_get_functiondef('public.bf_reward_odds()'::regprocedure);
  old_text text:=$old$return r||jsonb_build_object(
  'exploration',public.bf_exploration_reward_tiers(30),
  'exploration_duration',jsonb_build_object('min',1,'max',10,'each_duration_percentage',10,
   'level_10_unlock',10,'level_10_max',30,'level_10_each_duration_percentage',round(100::numeric/21,2),
   'level_30_unlock',30,'level_30_max',60,'level_30_each_duration_percentage',round(100::numeric/31,2)));$old$;
  new_text text:=$new$return r||jsonb_build_object(
  'exploration',public.bf_exploration_reward_tiers(100),
  'exploration_duration',jsonb_build_object('min',1,'max',10,'each_duration_percentage',10,
   'level_10_unlock',10,'level_10_min',10,'level_10_max',30,'level_10_each_duration_percentage',round(100::numeric/21,2),
   'level_30_unlock',30,'level_30_min',30,'level_30_max',60,'level_30_each_duration_percentage',round(100::numeric/31,2),
   'level_40_unlock',40,'level_40_min',60,'level_40_max',120,'level_40_each_duration_percentage',round(100::numeric/61,2),
   'level_50_unlock',50,'level_50_min',120,'level_50_max',180,'level_50_each_duration_percentage',round(100::numeric/61,2),
   'level_60_unlock',60,'level_60_min',180,'level_60_max',240,'level_60_each_duration_percentage',round(100::numeric/61,2),
   'level_70_unlock',70,'level_70_min',240,'level_70_max',300,'level_70_each_duration_percentage',round(100::numeric/61,2),
   'level_80_unlock',80,'level_80_min',300,'level_80_max',360,'level_80_each_duration_percentage',round(100::numeric/61,2),
   'level_90_unlock',90,'level_90_min',360,'level_90_max',420,'level_90_each_duration_percentage',round(100::numeric/61,2),
   'level_100_unlock',100,'level_100_min',420,'level_100_max',480,'level_100_each_duration_percentage',round(100::numeric/61,2)));$new$;
begin
  if position(old_text in definition)>0 then
    execute replace(definition,old_text,new_text);
  elsif position(new_text in definition)=0 then
    raise exception 'Unexpected public exploration odds payload; inspect before extending it.';
  end if;
end
$public_odds$;

revoke all on function public.bf_exploration_max_duration(integer) from public,anon;
grant execute on function public.bf_exploration_max_duration(integer) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
