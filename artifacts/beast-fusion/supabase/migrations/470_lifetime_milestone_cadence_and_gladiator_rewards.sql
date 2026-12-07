begin;

do $patch_quest_targets$
declare
  definition text;
  old_cards text;
  new_cards text;
  old_wins text;
  new_wins text;
  old_common text;
  new_common text;
  old_uncommon text;
  new_uncommon text;
begin
  select pg_get_functiondef(
    'public.bf_quest_milestone_target(text,integer)'::regprocedure
  ) into definition;

  old_cards:=$old_cards$if p_quest_id='cards_collected' then
    return 50+(p_step*50);$old_cards$;
  new_cards:=$new_cards$if p_quest_id='cards_collected' then
    return 100+(p_step*100);$new_cards$;
  if position(old_cards in definition)=0 then
    raise exception 'Expected card-copy milestone target was not found';
  end if;
  definition:=replace(definition,old_cards,new_cards);

  old_wins:=$old_wins$elsif p_quest_id in ('gladiator_correct_guesses','gladiator_incorrect_guesses')
    or left(p_quest_id,5)='wins:' then
    return case when p_step=0 then 10 when p_step=1 then 20 when p_step=2 then 40
      else 40+((p_step-2)*20) end;$old_wins$;
  new_wins:=$new_wins$elsif p_quest_id in ('gladiator_correct_guesses','gladiator_incorrect_guesses') then
    return case when p_step=0 then 10 when p_step=1 then 20 when p_step=2 then 40
      else 40+((p_step-2)*20) end;
  elsif left(p_quest_id,5)='wins:' then
    if split_part(p_quest_id,':',3)='hard'
      or split_part(p_quest_id,':',2)='trophy_wars' then
      return (p_step+1)*5;
    elsif split_part(p_quest_id,':',2) in ('beastdoku','youknow','connect_four','chess','checkers') then
      return ((p_step/3)*20)+(case (p_step%3) when 0 then 5 when 1 then 10 else 20 end);
    else
      return case when p_step=0 then 10 when p_step=1 then 20 when p_step=2 then 40
        else 40+((p_step-2)*20) end;
    end if;$new_wins$;
  if position(old_wins in definition)=0 then
    raise exception 'Expected lifetime game milestone target was not found';
  end if;
  definition:=replace(definition,old_wins,new_wins);

  old_common:=$old_common$elsif p_quest_id='cards_rarity:common' then
    return 50+(p_step*50);$old_common$;
  new_common:=$new_common$elsif p_quest_id='cards_rarity:common' then
    return 100+(p_step*100);$new_common$;
  if position(old_common in definition)=0 then
    raise exception 'Expected common-card milestone target was not found';
  end if;
  definition:=replace(definition,old_common,new_common);

  old_uncommon:=$old_uncommon$elsif p_quest_id='cards_rarity:uncommon' then
    return case when p_step=0 then 25 when p_step=1 then 50 when p_step=2 then 100
      else 100+((p_step-2)*50) end;$old_uncommon$;
  new_uncommon:=$new_uncommon$elsif p_quest_id='cards_rarity:uncommon' then
    return 75+(p_step*75);$new_uncommon$;
  if position(old_uncommon in definition)=0 then
    raise exception 'Expected uncommon-card milestone target was not found';
  end if;
  definition:=replace(definition,old_uncommon,new_uncommon);

  execute definition;
end
$patch_quest_targets$;

do $patch_engagement_state$
declare
  definition text;
  old_rewards text;
  new_rewards text;
begin
  select pg_get_functiondef(
    'public.bf_quest_engagement_lifelong_state(uuid)'::regprocedure
  ) into definition;

  old_rewards:=$old_rewards$'rewards',jsonb_build_object('coins',500,'accountXp',500,'randomCrates',1,
      'fusionCells',public.bf_quest_milestone_fusion_cells(p_user,g.quest_id))$old_rewards$;
  new_rewards:=$new_rewards$'rewards',case when g.quest_id='gladiator_incorrect_guesses' then
      jsonb_build_object('coins',250,'accountXp',250)
    else jsonb_build_object('coins',500,'accountXp',500,'randomCrates',1,
      'fusionCells',public.bf_quest_milestone_fusion_cells(p_user,g.quest_id))
    end$new_rewards$;
  if position(old_rewards in definition)=0 then
    raise exception 'Expected lifetime Gladiator Pit reward preview was not found';
  end if;
  execute replace(definition,old_rewards,new_rewards);
end
$patch_engagement_state$;

do $patch_quest_claim$
declare
  definition text;
  old_rewards text;
  new_rewards text;
  old_variant text;
  new_variant text;
begin
  select pg_get_functiondef(
    'public.bf_quest_claim(text,text)'::regprocedure
  ) into definition;

  old_rewards:=$old_rewards$    reward_coins:=500;
    reward_xp:=500;
    reward_random_crates:=1;
    reward_fusion_cells:=case when (step_value+1)%3=0 then 1 else 0 end;$old_rewards$;
  new_rewards:=$new_rewards$    if p_quest_id='gladiator_incorrect_guesses' then
      reward_coins:=250;
      reward_xp:=250;
      reward_random_crates:=0;
      reward_fusion_cells:=0;
    else
      reward_coins:=500;
      reward_xp:=500;
      reward_random_crates:=1;
      reward_fusion_cells:=case when (step_value+1)%3=0 then 1 else 0 end;
    end if;$new_rewards$;
  if position(old_rewards in definition)=0 then
    raise exception 'Expected lifetime quest reward assignment was not found';
  end if;
  definition:=replace(definition,old_rewards,new_rewards);

  old_variant:=$old_variant$if p_period='lifetime' and (step_value+1)%5=0 then$old_variant$;
  new_variant:=$new_variant$if p_period='lifetime' and p_quest_id<>'gladiator_incorrect_guesses'
    and (step_value+1)%5=0 then$new_variant$;
  if position(old_variant in definition)=0 then
    raise exception 'Expected lifetime variant bonus condition was not found';
  end if;
  execute replace(definition,old_variant,new_variant);
end
$patch_quest_claim$;

do $assert_milestone_rules$
declare
  quest_id text;
  game_name text;
  state jsonb;
  miss_rewards jsonb;
begin
  if public.bf_quest_milestone_target('cards_collected',0) is distinct from 100
    or public.bf_quest_milestone_target('cards_collected',2) is distinct from 300
    or public.bf_quest_milestone_target('cards_rarity:common',0) is distinct from 100
    or public.bf_quest_milestone_target('cards_rarity:common',1) is distinct from 200
    or public.bf_quest_milestone_target('cards_rarity:uncommon',0) is distinct from 75
    or public.bf_quest_milestone_target('cards_rarity:uncommon',1) is distinct from 150 then
    raise exception 'Card collection milestone thresholds are incorrect';
  end if;

  foreach quest_id in array array[
    'wins:beastdoku:normal','wins:youknow:solo','wins:connect_four:solo',
    'wins:chess:normal','wins:checkers:normal'
  ] loop
    if array[
      public.bf_quest_milestone_target(quest_id,0),
      public.bf_quest_milestone_target(quest_id,1),
      public.bf_quest_milestone_target(quest_id,2),
      public.bf_quest_milestone_target(quest_id,3),
      public.bf_quest_milestone_target(quest_id,4),
      public.bf_quest_milestone_target(quest_id,5)
    ] is distinct from array[5,10,20,25,30,40] then
      raise exception 'Win milestone pattern is incorrect for %',quest_id;
    end if;
  end loop;

  foreach game_name in array array['beastdoku','connect_four','chess','checkers'] loop
    if public.bf_quest_milestone_target('wins:'||game_name||':hard',0) is distinct from 5
      or public.bf_quest_milestone_target('wins:'||game_name||':hard',1) is distinct from 10
      or public.bf_quest_milestone_target('wins:'||game_name||':hard',2) is distinct from 15 then
      raise exception 'Hard-mode win milestones are incorrect for %',game_name;
    end if;
  end loop;

  if public.bf_quest_milestone_target('wins:trophy_wars:solo',0) is distinct from 5
    or public.bf_quest_milestone_target('wins:trophy_wars:solo',1) is distinct from 10
    or public.bf_quest_milestone_target('wins:blackjack:solo',0) is distinct from 10 then
    raise exception 'Trophy Wars or unchanged win milestone thresholds are incorrect';
  end if;

  state:=public.bf_quest_engagement_lifelong_state('00000000-0000-0000-0000-000000000000'::uuid);
  select item->'rewards' into miss_rewards
  from jsonb_array_elements(state) item
  where item->>'id'='gladiator_incorrect_guesses';
  if miss_rewards is distinct from jsonb_build_object('coins',250,'accountXp',250) then
    raise exception 'Gladiator Pit missed-guess reward preview includes extra rewards';
  end if;
end
$assert_milestone_rules$;

commit;
