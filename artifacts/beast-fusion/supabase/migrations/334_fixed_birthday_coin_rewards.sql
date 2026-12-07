begin;

-- Birthday coins are a fixed part of the announced package, not a gameplay
-- payout. Preserve that exact amount on weekends while retaining normal
-- weekend doubling for other Inbox coin gifts.
do $patch_weekend_coin_rule$
declare definition text;old_text text;new_text text;target_function regprocedure;
begin
  old_text:=$old$if public.bf_is_double_reward_weekend(clock_timestamp()) and not raid_reward then$old$;
  new_text:=$new$if public.bf_is_double_reward_weekend(clock_timestamp()) and not raid_reward
    and event_details->'fixed_coin_reward' is distinct from 'true'::jsonb then$new$;
  foreach target_function in array array[
    'public.bf_credit_coins(uuid,text,text,integer,jsonb)'::regprocedure,
    'public.bf_credit_coins(uuid,text,text,bigint,jsonb)'::regprocedure
  ] loop
    definition:=pg_get_functiondef(target_function);
    if position(new_text in definition)=0 then
      if position(old_text in definition)=0 then
        raise exception 'Could not locate the weekend coin multiplier rule in %',target_function;
      end if;
      definition:=replace(definition,old_text,new_text);
      execute definition;
    end if;
  end loop;
end $patch_weekend_coin_rule$;

-- Tag only coins claimed from the annual birthday message as fixed. Other
-- Inbox coin gifts keep the existing weekend multiplier behavior.
do $patch_birthday_coin_source$
declare definition text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_inbox_claim(uuid)'::regprocedure);
  old_text:=$old$perform public.bf_credit_coins(uid,'inbox:'||m.id||':'||idx,'admin',qty,jsonb_build_object('message_id',m.id));$old$;
  new_text:=$new$perform public.bf_credit_coins(uid,'inbox:'||m.id||':'||idx,'admin',qty,
      jsonb_build_object('message_id',m.id)||
      case when exists(
        select 1 from public.bf_birthday_reward_deliveries d where d.message_id=m.id
      ) then jsonb_build_object('fixed_coin_reward',true) else '{}'::jsonb end);$new$;
  if position(new_text in definition)=0 then
    if position(old_text in definition)=0 then
      raise exception 'Could not locate the Inbox coin-claim handler';
    end if;
    definition:=replace(definition,old_text,new_text);
    execute definition;
  end if;
end $patch_birthday_coin_source$;

notify pgrst,'reload schema';
commit;
