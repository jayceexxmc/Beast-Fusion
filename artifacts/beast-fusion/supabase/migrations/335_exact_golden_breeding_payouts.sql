begin;

-- Golden breeding promises a 1,000–10,000 coin result from its food roll.
-- Mark that award as fixed so weekend bonuses do not change the displayed
-- payout or the corresponding wallet/event amount.
do $patch_golden_fixed_coins$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_care_golden_breed_action(text,jsonb)'::regprocedure);
  old_text:=$old$jsonb_build_object('card_id',card_row.id,'food',breeding.food_required,'is_golden',true)$old$;
  new_text:=$new$jsonb_build_object('card_id',card_row.id,'food',breeding.food_required,'is_golden',true,'fixed_coin_reward',true)$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then
      raise exception 'Could not locate Golden breeding coin reward details';
    end if;
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;
end $patch_golden_fixed_coins$;

notify pgrst,'reload schema';
commit;
