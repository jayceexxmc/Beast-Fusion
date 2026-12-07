begin;

-- Keep the existing 5% injury roll and two-hour timer. Injured Playpen trips
-- still roll the normal rewards, but numeric rewards are halved. Classic Care
-- Den injuries remain unchanged. Card quantities and cosmetic rolls stay full.
do $patch$
declare
  definition text;
  old_declaration text := $old$injury_deadline timestamptz;trip_config jsonb;$old$;
  new_declaration text := $new$injury_deadline timestamptz;injured_trip boolean:=false;playpen_trip boolean:=false;trip_config jsonb;$new$;
  old_start_trip_mode text := $old$'required_taps',minutes*20,'taps',0,'ends_at',$old$;
  new_start_trip_mode text := $new$'required_taps',minutes*20,'taps',0,'playpen_mode',case when coalesce(p_payload->>'playpen','false')='true' then true else false end,'ends_at',$new$;
  old_finish_trip_mode text := $old$minutes:=(a.exploration->>'minutes')::integer;
    odds:=public.bf_exploration_trip_rewards(minutes,a.exploration->>'tier');$old$;
  new_finish_trip_mode text := $new$minutes:=(a.exploration->>'minutes')::integer;
    playpen_trip:=coalesce((a.exploration->>'playpen_mode')::boolean,false);
    odds:=public.bf_exploration_trip_rewards(minutes,a.exploration->>'tier');$new$;
  old_injury_branch text := $old$
     event:=jsonb_build_object('kind','injury','injury_reason',injury_text,'injured_until',injury_deadline,
      'message',injury_text||' No rewards this trip. Wait 2 hours or use 20 food to heal.');
    else
     roll:=roll-100;
     if roll<(odds#>>'{coins,chance}')::numeric*20 then$old$;
  new_injury_branch text := $new$
     event:=jsonb_build_object('kind','injury','injury_reason',injury_text,'injured_until',injury_deadline,
      'message',injury_text||' No rewards this trip. Wait 2 hours or use 20 food to heal.');
     if playpen_trip then
      injured_trip:=true;
      roll:=public.bf_random_int(1900);
     else
      roll:=-1;
     end if;
    else
     roll:=roll-100;
    end if;
    if roll>=0 then
     if roll<(odds#>>'{coins,chance}')::numeric*20 then$new$;
  old_coins_amount text := $old$amount:=public.bf_random_int((odds#>>'{coins,max}')::integer-(odds#>>'{coins,min}')::integer+1)+(odds#>>'{coins,min}')::integer;$old$;
  new_coins_amount text := $new$amount:=public.bf_random_int((odds#>>'{coins,max}')::integer-(odds#>>'{coins,min}')::integer+1)+(odds#>>'{coins,min}')::integer;
      if injured_trip then amount:=amount/2;end if;$new$;
  old_coins_credit text := $old$perform public.bf_credit_coins(uid,'care:'||(a.exploration->>'id'),'care',amount,jsonb_build_object('card_id',p.card_id));$old$;
  new_coins_credit text := $new$if amount>0 then
       perform public.bf_credit_coins(uid,'care:'||(a.exploration->>'id'),'care',amount,jsonb_build_object('card_id',p.card_id));
      end if;$new$;
  old_food_amount text := $old$amount:=public.bf_random_int((odds#>>'{food,max}')::integer-(odds#>>'{food,min}')::integer+1)+(odds#>>'{food,min}')::integer;$old$;
  new_food_amount text := $new$amount:=public.bf_random_int((odds#>>'{food,max}')::integer-(odds#>>'{food,min}')::integer+1)+(odds#>>'{food,min}')::integer;
      if injured_trip then amount:=amount/2;end if;$new$;
  old_xp_amount text := $old$delta:=public.bf_random_int((odds#>>'{xp_gain,max}')::integer-(odds#>>'{xp_gain,min}')::integer+1)+(odds#>>'{xp_gain,min}')::integer;$old$;
  new_xp_amount text := $new$delta:=public.bf_random_int((odds#>>'{xp_gain,max}')::integer-(odds#>>'{xp_gain,min}')::integer+1)+(odds#>>'{xp_gain,min}')::integer;
      if injured_trip then delta:=delta/2;end if;$new$;
  old_guaranteed_xp text := $old$account_xp:=minutes*5;$old$;
  new_guaranteed_xp text := $new$account_xp:=minutes*5;
     if injured_trip then account_xp:=account_xp/2;end if;$new$;
  old_reward_tail text := $old$
       'message',(event->>'message')||' Guaranteed trip bonus: +'||account_xp||
         ' account XP and up to +'||account_xp||' Care XP.');
    end if;
    update public.bf_care_active set exploration=null where user_id=uid;$old$;
  new_reward_tail text := $new$
       'message',(event->>'message')||' Guaranteed trip bonus: +'||account_xp||
         ' account XP and up to +'||account_xp||' Care XP.');
    if injured_trip then
     event:=event||jsonb_build_object('reward_kind',event->>'kind','kind','injury',
      'injury_reason',injury_text,'injured_until',injury_deadline);
     event:=jsonb_set(event,'{message}',to_jsonb(
      injury_text||' '||(event->>'message')||' Numeric trip rewards were halved, rounded down.'));
    end if;
    end if;
    update public.bf_care_active set exploration=null where user_id=uid;$new$;
begin
  definition:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);

  if position(old_declaration in definition)>0 then
    if length(definition)-length(replace(definition,old_declaration,''))<>length(old_declaration) then
      raise exception 'Unexpected duplicate Care Den injury declaration';
    end if;
    definition:=replace(definition,old_declaration,new_declaration);
  elsif position(new_declaration in definition)=0 then
    raise exception 'Unexpected Care Den injury declaration';
  end if;

  if position(old_start_trip_mode in definition)>0 then
    definition:=replace(definition,old_start_trip_mode,new_start_trip_mode);
  elsif position(new_start_trip_mode in definition)=0 then
    raise exception 'Unexpected Care Den exploration start payload';
  end if;

  if position(old_finish_trip_mode in definition)>0 then
    definition:=replace(definition,old_finish_trip_mode,new_finish_trip_mode);
  elsif position(new_finish_trip_mode in definition)=0 then
    raise exception 'Unexpected Care Den exploration mode selection';
  end if;

  if position(old_injury_branch in definition)>0 then
    if length(definition)-length(replace(definition,old_injury_branch,''))<>length(old_injury_branch) then
      raise exception 'Unexpected duplicate Care Den injury reward branch';
    end if;
    definition:=replace(definition,old_injury_branch,new_injury_branch);
  elsif position(new_injury_branch in definition)=0 then
    raise exception 'Unexpected Care Den injury reward branch';
  end if;

  if position(old_coins_amount in definition)>0 then
    definition:=replace(definition,old_coins_amount,new_coins_amount);
  elsif position(new_coins_amount in definition)=0 then
    raise exception 'Unexpected Care Den coin reward calculation';
  end if;

  if position(old_coins_credit in definition)>0 then
    definition:=replace(definition,old_coins_credit,new_coins_credit);
  elsif position(new_coins_credit in definition)=0 then
    raise exception 'Unexpected Care Den coin credit path';
  end if;

  if position(old_food_amount in definition)>0 then
    definition:=replace(definition,old_food_amount,new_food_amount);
  elsif position(new_food_amount in definition)=0 then
    raise exception 'Unexpected Care Den food reward calculation';
  end if;

  if position(old_xp_amount in definition)>0 then
    definition:=replace(definition,old_xp_amount,new_xp_amount);
  elsif position(new_xp_amount in definition)=0 then
    raise exception 'Unexpected Care Den Pet XP reward calculation';
  end if;

  if position(old_guaranteed_xp in definition)>0 then
    definition:=replace(definition,old_guaranteed_xp,new_guaranteed_xp);
  elsif position(new_guaranteed_xp in definition)=0 then
    raise exception 'Unexpected Care Den guaranteed XP calculation';
  end if;

  if position(old_reward_tail in definition)>0 then
    definition:=replace(definition,old_reward_tail,new_reward_tail);
  elsif position(new_reward_tail in definition)=0 then
    raise exception 'Unexpected Care Den exploration reward event construction';
  end if;

  execute definition;
end
$patch$;

notify pgrst, 'reload schema';
commit;
