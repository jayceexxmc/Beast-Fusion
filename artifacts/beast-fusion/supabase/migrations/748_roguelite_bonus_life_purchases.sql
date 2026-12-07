begin;

set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $roguelite_bonus_life_patch$
declare
  v_definition text;
  v_old text;
  v_new text;
begin
  v_definition := pg_get_functiondef(
    'public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure
  );

  if position('elsif p_action=''buy_bonus_life'' then' in v_definition) = 0 then
    v_old := $old$p_action not in ('buy_shop_item','save_relic','save_pack','reroll_shop','upgrade_card','edit_deck','create_deck','rename_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$old$;
    v_new := $new$p_action not in ('buy_shop_item','buy_bonus_life','save_relic','save_pack','reroll_shop','upgrade_card','edit_deck','create_deck','rename_deck','set_main_deck','choose_event','skip_boss','forfeit_run')$new$;
    if position(v_old in v_definition) = 0 then
      raise exception 'Could not locate the Roguelite action allowlist for the Bonus Life purchase.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := $old$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck','buy_shop_item','rename_deck','save_pack','reroll_shop')$old$;
    v_new := $new$if r.status='awaiting_life' and p_action not in ('forfeit_run','create_deck','edit_deck','set_main_deck','buy_shop_item','buy_bonus_life','rename_deck','save_pack','reroll_shop')$new$;
    if position(v_old in v_definition) = 0 then
      raise exception 'Could not locate the awaiting-life action guard.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := $old$  elsif p_action='buy_shop_item' then$old$;
    v_new := $new$  elsif p_action='buy_bonus_life' then
    if p_payload->>'source'='shop' then
      select value into item
        from jsonb_array_elements(coalesce(r.shop,'[]'::jsonb)) value
        where value->>'id'='bonus_life' and value->>'kind'='upgrade';
      if item is null or coalesce((item->>'purchased')::boolean,false) then
        raise exception 'The Bonus Life shop offer is no longer available.';
      end if;
    elsif p_payload->>'source'='defeat' then
      if r.status<>'awaiting_life' or coalesce(r.last_result->>'outcome','')<>'loss' then
        raise exception 'A Bonus Life can only be bought after a defeat.';
      end if;
    else
      raise exception 'Choose the shop or defeat Bonus Life offer.';
    end if;
    if r.bonus_lives>=3 then
      raise exception 'You already have the maximum of 3 Bonus Lives.';
    end if;
    if p_payload->>'currency'='RP' then
      if r.rogue_points<100 then
        raise exception 'You need % more Rogue Points for a Bonus Life.',greatest(0,100-r.rogue_points);
      end if;
      update public.bf_complex_roguelite_runs
        set rogue_points=rogue_points-100,bonus_lives=bonus_lives+1,updated_at=clock_timestamp()
        where id=r.id;
    elsif p_payload->>'currency'='coins' then
      insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
      update public.bf_wallets set balance=balance-10000,updated_at=clock_timestamp()
        where user_id=uid and balance>=10000;
      if not found then
        raise exception 'You need % more coins for a Bonus Life.',
          greatest(0,10000-coalesce((select balance from public.bf_wallets where user_id=uid),0));
      end if;
      insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
        values(uid,'roguelite-bonus-life:'||p_request::text,'complex_roguelite',-10000,
          jsonb_build_object('source','roguelite_bonus_life','run_id',r.id,
            'purchase_context',p_payload->>'source'));
      update public.bf_complex_roguelite_runs
        set bonus_lives=bonus_lives+1,updated_at=clock_timestamp()
        where id=r.id;
    else
      raise exception 'Choose Rogue Points or coins for the Bonus Life.';
    end if;
    if p_payload->>'source'='shop' then
      update public.bf_complex_roguelite_runs
        set shop=(
          select coalesce(jsonb_agg(
            case when value->>'id'='bonus_life'
              then jsonb_set(value,'{purchased}','true'::jsonb,true)
              else value end
          ),'[]'::jsonb)
          from jsonb_array_elements(coalesce(shop,'[]'::jsonb)) value
        ),updated_at=clock_timestamp()
        where id=r.id;
    else
      update public.bf_complex_roguelite_runs
        set last_result=jsonb_set(coalesce(last_result,'{}'::jsonb),'{summary}',
          to_jsonb(coalesce(last_result->>'summary','Defeat.')
            ||' A Bonus Life was purchased; retry is available.'),true),
          updated_at=clock_timestamp()
        where id=r.id;
    end if;

  elsif p_action='buy_shop_item' then$new$;
    if position(v_old in v_definition) = 0 then
      raise exception 'Could not locate the Roguelite shop purchase branch.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);
  end if;

  if position('p_action not in (''buy_shop_item'',''buy_bonus_life''' in v_definition) = 0
    or position('''buy_bonus_life'',''rename_deck''' in v_definition) = 0 then
    raise exception 'The Bonus Life action is missing an allowlist or awaiting-life permission.';
  end if;
  execute v_definition;

  v_definition := pg_get_functiondef(
    'public.bf_roguelite_settle_match(uuid)'::regprocedure
  );

  v_old := $old$next_status:=case
      when r.bonus_lives>0 or (b.level=10 and b.boss and not b.optional_boss) then 'awaiting_life'
      else 'complete'
    end;$old$;
  v_new := $new$next_status:='awaiting_life';$new$;
  if position(v_old in v_definition) > 0 then
    v_definition := replace(v_definition, v_old, v_new);
  elsif position('next_status:=''awaiting_life''' in v_definition) = 0 then
    raise exception 'Could not locate the Roguelite defeat status rule.';
  end if;

  v_old := $old$when b.level=10 and b.boss and not b.optional_boss
        then 'Defeat · skip the Floor 10 Boss to continue at Floor 11.'$old$;
  v_new := $new$when b.level=10 and b.boss and not b.optional_boss
        then 'Defeat · buy a Bonus Life for 100 RP or 10,000 coins to retry, or skip to continue at Floor 11.'$new$;
  if position(v_old in v_definition) > 0 then
    v_definition := replace(v_definition, v_old, v_new);
  elsif position('buy a Bonus Life for 100 RP or 10,000 coins to retry, or skip' in v_definition) = 0 then
    raise exception 'Could not locate the Floor 10 defeat summary.';
  end if;

  v_old := $old$when next_status='awaiting_life'
        then 'Defeat · use a Bonus Life to retry this same battle, or forfeit the run.'$old$;
  v_new := $new$when next_status='awaiting_life'
        then 'Defeat · buy a Bonus Life for 100 RP or 10,000 coins, or use one already held to retry this battle. You can also forfeit the run.'$new$;
  if position(v_old in v_definition) > 0 then
    v_definition := replace(v_definition, v_old, v_new);
  elsif position('buy a Bonus Life for 100 RP or 10,000 coins, or use one already held' in v_definition) = 0 then
    raise exception 'Could not locate the awaiting-life defeat summary.';
  end if;

  execute v_definition;
end
$roguelite_bonus_life_patch$;

notify pgrst, 'reload schema';

commit;
