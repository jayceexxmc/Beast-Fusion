begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $roguelite_double_weekend_settlement_814$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);

  if strpos(v_definition,'roguelite_double_weekend_settlement_814')=0 then
    v_old:='v_encounter jsonb; v_pack jsonb; v_encounter_rp integer:=0; v_bonus_coins integer:=0;';
    v_new:=v_old||' v_awarded_coin_reward bigint:=0; v_reward_multiplier integer:=1;'
      ||' v_previous_xp_skip text; v_previous_account_xp_skip text;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add Rogue Run weekend settlement variables.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$insert into public.bf_wallets(user_id) values(r.user_id) on conflict do nothing;
    update public.bf_wallets set balance=balance+coin_reward,updated_at=clock_timestamp() where user_id=r.user_id;
    insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
      values(r.user_id,'roguelite-win:'||p_match::text,'complex_roguelite',coin_reward,
        jsonb_build_object('source','complex_roguelite_win','run_id',r.id,
      'boss',b.boss,'bonus_coins',v_bonus_coins));$old$;
    v_new:=$new$-- roguelite_double_weekend_settlement_814: scale once and receipt actual wins.
    v_reward_multiplier:=case
      when public.bf_user_reward_bonus_active(r.user_id,clock_timestamp()) then 2
      else 1
    end;
    perform public.bf_credit_coins(
      r.user_id,
      'roguelite-win:'||p_match::text,
      'complex_roguelite',
      coin_reward::bigint*v_reward_multiplier,
      jsonb_build_object(
        'source','complex_roguelite_win',
        'run_id',r.id,
        'boss',b.boss,
        'base_coin_reward',coin_reward,
        'bonus_coins',v_bonus_coins*v_reward_multiplier,
        'base_bonus_coins',v_bonus_coins,
        'account_xp',coin_reward::bigint*v_reward_multiplier,
        'reward_bonus_multiplier',v_reward_multiplier,
        'weekend_reward_multiplier',v_reward_multiplier,
        'fixed_coin_reward',true
      )
    );
    select event.amount,
      coalesce(
        nullif(event.details->>'reward_bonus_multiplier','')::integer,
        nullif(event.details->>'weekend_reward_multiplier','')::integer,
        1
      )
    into v_awarded_coin_reward,v_reward_multiplier
    from public.bf_coin_events event
    where event.user_id=r.user_id
      and event.event_key='roguelite-win:'||p_match::text;
    if not found then
      raise exception 'Rogue Run coin settlement did not create a reward receipt.';
    end if;
    coin_reward:=v_awarded_coin_reward::integer;
    v_bonus_coins:=v_bonus_coins*v_reward_multiplier;

    v_previous_xp_skip:=current_setting('bf.weekend_skip_xp',true);
    v_previous_account_xp_skip:=current_setting('bf.weekend_skip_account_xp',true);
    perform set_config('bf.weekend_skip_xp','true',true);
    perform set_config('bf.weekend_skip_account_xp','true',true);
    update public.profiles
    set total_xp=total_xp+v_awarded_coin_reward,
      level=public.level_for_xp((total_xp+v_awarded_coin_reward)::integer)
    where id=r.user_id;
    if not found then
      raise exception 'Rogue Run account XP could not be applied.';
    end if;
    perform set_config('bf.weekend_skip_xp',coalesce(v_previous_xp_skip,''),true);
    perform set_config('bf.weekend_skip_account_xp',
      coalesce(v_previous_account_xp_skip,''),true);$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not replace the Rogue Run coin-credit block.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$summary:='Victory · +'||coin_reward::text||' coins.';$old$;
    v_new:=$new$summary:='Victory · +'||coin_reward::text
      ||' coins and +'||coin_reward::text||' account XP.';$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not update the Rogue Run victory reward summary.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$'summary',summary,'bonus_coins',v_bonus_coins,'auto_retry',auto_retry,$old$;
    v_new:=$new$'summary',summary,
     'coins',case when won then coin_reward else 0 end,
     'account_xp',case when won then coin_reward else 0 end,
     'reward_bonus_multiplier',case when won then v_reward_multiplier else 1 end,
     'bonus_coins',v_bonus_coins,'auto_retry',auto_retry,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add the Rogue Run coin and XP settlement receipts.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_double_weekend_settlement_814$;

do $roguelite_double_weekend_summary_814$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure
  );

  if strpos(v_definition,'roguelite_double_weekend_summary_814')=0 then
    v_old:='  event_rp integer:=0;';
    v_new:=v_old||E'\n  v_coin_reward bigint:=0;'
      ||E'\n  v_account_xp bigint:=0;'
      ||E'\n  v_reward_multiplier integer:=1;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add Rogue Run reward summary variables.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$return jsonb_build_object($old$;
    v_new:=$new$-- roguelite_double_weekend_summary_814: show the exact settled bot rewards.
  select coalesce(max(event.amount),0),
    coalesce(max(nullif(event.details->>'account_xp','')::bigint),0),
    coalesce(max(nullif(event.details->>'reward_bonus_multiplier','')::integer),1)
  into v_coin_reward,v_account_xp,v_reward_multiplier
  from public.bf_coin_events event
  where event.user_id=p_user
    and event.event_key='roguelite-win:'||p_match::text;

  return jsonb_build_object($new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not add settled coin and XP values to the Rogue Run battle summary.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$    'total_rp',turn_rp+margin_rp+relic_rp+event_rp,
    'pack_reward',b.encounter_reward,$old$;
    v_new:=$new$    'total_rp',turn_rp+margin_rp+relic_rp+event_rp,
    'coins',v_coin_reward,
    'account_xp',v_account_xp,
    'reward_bonus_multiplier',v_reward_multiplier,
    'pack_reward',b.encounter_reward,$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not include coin and XP rewards in the Rogue Run battle summary.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$roguelite_double_weekend_summary_814$;

do $verify_roguelite_double_weekend_rewards_814$
declare
  v_settlement text;
  v_summary text;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_settlement;
  select pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure)
    into v_summary;
  if strpos(v_settlement,'roguelite_double_weekend_settlement_814')=0
    or strpos(v_settlement,'bf_user_reward_bonus_active(r.user_id,clock_timestamp())')=0
    or strpos(v_settlement,'bf.weekend_skip_account_xp')=0
    or strpos(v_settlement,'''account_xp'',case when won then coin_reward else 0 end')=0
    or strpos(v_summary,'roguelite_double_weekend_summary_814')=0
    or strpos(v_summary,'''account_xp'',v_account_xp')=0 then
    raise exception 'Rogue Run weekend coin and account XP settlement is incomplete.';
  end if;
end
$verify_roguelite_double_weekend_rewards_814$;

notify pgrst,'reload schema';
commit;
