begin;
set local lock_timeout = '5s';

-- Higher wagers can create uncapped negative balances in the wagered games.
-- Remove the legacy global wallet floor as well as its write guard.
alter table public.bf_wallets
  drop constraint if exists bf_wallets_balance_check;
drop trigger if exists bf_wallet_debit_floor_guard on public.bf_wallets;

alter table public.bf_mini_seats
  drop constraint if exists bf_mini_seats_bet_check,
  drop constraint if exists bf_mini_seats_coin_multiplier_check,
  add constraint bf_mini_seats_bet_check check (bet between 1 and 10000),
  add constraint bf_mini_seats_coin_multiplier_check check (coin_multiplier in (1, 2, 4, 5, 8, 10, 30));
alter table public.bf_mini_seats
  add column if not exists coin_shields_used integer not null default 0
    check (coin_shields_used between 0 and 10);

alter table public.bf_gladiator_bets
  drop constraint if exists bf_gladiator_bets_wager_check,
  add constraint bf_gladiator_bets_wager_check check (wager between 1 and 10000);
alter table public.bf_gladiator_bets
  add column if not exists coin_shields_used integer not null default 0
    check (coin_shields_used between 0 and 10);

create or replace function public.bf_coin_shield_consume_many(
  p_user uuid, p_event_key text, p_quantity integer, p_details jsonb default '{}'::jsonb
) returns boolean
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  current_balance integer;
  prior_delta integer;
  existing_count integer:=0;
  i integer;
begin
  if p_user is null or p_event_key is null or length(p_event_key)>220
     or p_quantity not between 1 and 10 then
    raise exception 'Invalid Coin Shield batch';
  end if;
  for i in 1..p_quantity loop
    select delta into prior_delta
    from public.bf_coin_shield_ledger
    where user_id=p_user and event_key=p_event_key||':'||i::text;
    if found then
      if prior_delta<>-1 then raise exception 'Coin Shield event key reused'; end if;
      existing_count:=existing_count+1;
    end if;
  end loop;
  if existing_count=p_quantity then return true; end if;
  if existing_count>0 then raise exception 'Incomplete Coin Shield batch already exists'; end if;

  select balance into current_balance
  from public.bf_coin_shields where user_id=p_user for update;
  if coalesce(current_balance,0)<p_quantity then return false; end if;
  for i in 1..p_quantity loop
    if not public.bf_coin_shield_consume(
      p_user,p_event_key||':'||i::text,
      coalesce(p_details,'{}'::jsonb)||jsonb_build_object('shield_number',i,'shield_count',p_quantity)
    ) then
      raise exception 'Coin Shield balance changed';
    end if;
  end loop;
  return true;
end
$function$;

create or replace function public.bf_coin_shield_refund_many(
  p_user uuid, p_event_key text, p_quantity integer, p_details jsonb default '{}'::jsonb
) returns boolean
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  prior_delta integer;
  existing_count integer:=0;
  i integer;
begin
  if p_user is null or p_event_key is null or length(p_event_key)>220
     or p_quantity not between 1 and 10 then
    raise exception 'Invalid Coin Shield refund batch';
  end if;
  for i in 1..p_quantity loop
    select delta into prior_delta
    from public.bf_coin_shield_ledger
    where user_id=p_user and event_key=p_event_key||':'||i::text;
    if found then
      if prior_delta<>1 then raise exception 'Coin Shield refund key reused'; end if;
      existing_count:=existing_count+1;
    end if;
  end loop;
  if existing_count=p_quantity then return true; end if;
  if existing_count>0 then raise exception 'Incomplete Coin Shield refund batch already exists'; end if;
  for i in 1..p_quantity loop
    perform public.bf_coin_shield_record(
      p_user,p_event_key||':'||i::text,'minigame',1,
      coalesce(p_details,'{}'::jsonb)||jsonb_build_object('shield_number',i,'shield_count',p_quantity)
    );
  end loop;
  return true;
end
$function$;

revoke all on function public.bf_coin_shield_consume_many(uuid,text,integer,jsonb) from public,anon,authenticated;
revoke all on function public.bf_coin_shield_refund_many(uuid,text,integer,jsonb) from public,anon,authenticated;

-- Allow 30x YouKnow stakes while retaining the existing 500-coin eligibility
-- check for high stakes and preserving legacy 4x/8x rooms.
do $patch$
declare
  definition text;
  changed text;
begin
  definition:=pg_get_functiondef('public.bf_mini_lobby_before_shield_opt_in(text,jsonb)'::regprocedure);
  if position('not in(''1'',''2'',''5'',''10'')' in definition)=0 then
    raise exception 'Unexpected YouKnow stake allowlist';
  end if;
  changed:=replace(definition,'not in(''1'',''2'',''5'',''10'')','not in(''1'',''2'',''5'',''10'',''30'')');
  changed:=replace(changed,'Choose 1x, 2x, 5x or 10x coin stakes','Choose 1x, 2x, 5x, 10x or 30x coin stakes');
  if position('not in(''1'',''2'',''5'',''10'',''30'')' in changed)=0 then
    raise exception 'Could not add the 30x YouKnow stake';
  end if;
  changed:=replace(changed,'in(8,10)','in(8,10,30)');
  execute changed;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_anchor text:='-- A wager is still charged only at start.';
  next_anchor text:='if r.game=''youknow'' then';
  start_at integer;
  next_at integer;
  body_tail text;
begin
  definition:=pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  start_at:=position(old_anchor in definition);
  if start_at=0 then raise exception 'Could not find Blackjack queue balance guard'; end if;
  body_tail:=substring(definition from start_at);
  next_at:=position(next_anchor in body_tail);
  if next_at=0 then raise exception 'Could not locate the end of the Blackjack queue balance guard'; end if;
  changed:=left(definition,start_at-1)
    ||'-- Blackjack wagers may exceed the current wallet balance.'
    ||chr(10)||' '
    ||substring(body_tail from next_at);
  changed:=replace(changed,'coin_multiplier in(8,10)','coin_multiplier in(8,10,30)');
  changed:=replace(changed,'s.coin_multiplier in(8,10)','s.coin_multiplier in(8,10,30)');
  execute changed;
end
$patch$;

-- Validate and charge opted-in shields when a minigame starts. They are spent
-- for any completed result, while the existing protection still applies only
-- to losses. Quick rooms use their own starter, so call the same helper there.
create or replace function public.bf_mini_charge_start_shields(p_room uuid)
returns integer
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  game_value text;
  seat_row public.bf_mini_seats;
  required_shields integer;
  charged integer:=0;
begin
  select game into game_value from public.bf_mini_rooms where id=p_room for update;
  if game_value is null then raise exception 'Minigame room not found'; end if;
  for seat_row in
    select * from public.bf_mini_seats
    where room_id=p_room and not is_bot and not forfeited and user_id is not null
      and coin_shield_opt_in and coin_shields_used=0
    order by user_id for update
  loop
    required_shields:=case
      when game_value='blackjack' then greatest(1,ceil(seat_row.bet::numeric/1000)::integer)
      when game_value='youknow' and seat_row.coin_multiplier=30 then 3
      else 1
    end;
    if not public.bf_coin_shield_consume_many(
      seat_row.user_id,'mini-start:'||p_room::text||':'||seat_row.user_id::text,
      required_shields,jsonb_build_object('room_id',p_room,'game',game_value,'reason','game_start')
    ) then
      raise exception 'You need % Coin Shields to start with protection selected',required_shields;
    end if;
    update public.bf_mini_seats set coin_shields_used=required_shields
    where room_id=p_room and seat=seat_row.seat;
    charged:=charged+required_shields;
  end loop;
  return charged;
end
$function$;
revoke all on function public.bf_mini_charge_start_shields(uuid) from public,anon,authenticated;

do $patch$
declare
  definition text;
  changed text;
  old_check text;
  old_charge text;
begin
  definition:=pg_get_functiondef('public.bf_mini_lobby_before_connect_four_player_order(text,jsonb)'::regprocedure);
  if position('difficulty_value text;' in definition)=0 then
    raise exception 'Unexpected minigame lobby declaration';
  end if;
  changed:=replace(definition,'difficulty_value text;','difficulty_value text; seat_row public.bf_mini_seats; required_shields integer;');
  old_check:=$old$
   select balance into available from public.bf_coin_shields where user_id=auth.uid() for update;
   if coalesce(available,0)<1 then raise exception 'You do not have a Coin Shield available';end if;
$old$;
  if position(old_check in changed)=0 then raise exception 'Could not find shield balance validation'; end if;
  changed:=replace(changed,old_check,$new$
   select * into seat_row from public.bf_mini_seats
    where room_id=rid and user_id=auth.uid() and not is_bot and not forfeited;
   required_shields:=case
    when game_value='blackjack' then greatest(1,ceil(seat_row.bet::numeric/1000)::integer)
    when game_value='youknow' and seat_row.coin_multiplier=30 then 3
    else 1
   end;
   select balance into available from public.bf_coin_shields where user_id=auth.uid() for update;
   if coalesce(available,0)<required_shields then
    raise exception 'You need % Coin Shields for this protection choice',required_shields;
   end if;
$new$);
  old_charge:=$old$
  update public.bf_mini_seats set coin_shield_opt_in=enabled
   where room_id=rid and user_id=auth.uid() and not is_bot;
 end if;
 return rid;
$old$;
  if position(old_charge in changed)=0 then raise exception 'Could not find shield consent update'; end if;
  changed:=replace(changed,old_charge,$new$
  update public.bf_mini_seats set coin_shield_opt_in=enabled
   where room_id=rid and user_id=auth.uid() and not is_bot;
 end if;
 if p_action='start' then perform public.bf_mini_charge_start_shields(rid); end if;
 return rid;
$new$);
  execute changed;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  removed integer;
begin
  definition:=pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  changed:=replace(definition,'if r.game=''youknow'' and not s.coin_multiplier in(8,10,30)','if r.game=''youknow'' and not s.coin_multiplier in(8,10,30)');
  if position('perform public.bf_mini_lobby_core(''fill_bots''' in definition)=0
     or position('perform public.bf_mini_lobby_core(''start''' in definition)=0 then
    raise exception 'Unexpected quick-start path';
  end if;
  changed:=replace(changed,
    '  perform public.bf_mini_lobby_core(''start'',jsonb_build_object(''room_id'',r.id));',
    '  perform public.bf_mini_charge_start_shields(r.id);'||chr(10)||
    '  perform public.bf_mini_lobby_core(''start'',jsonb_build_object(''room_id'',r.id));');
  if changed=definition then raise exception 'Could not add quick-start shield charging'; end if;
  execute changed;
end
$patch$;

-- Raise the Blackjack limit and remove affordability checks so the wager can
-- put the wallet below zero. The bet is still charged exactly once at start.
do $patch$
declare
  definition text;
  changed text;
begin
  definition:=pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);
  if position('if amount not between 1 and 1000 then raise exception ''Bet must be between 1 and 1000 coins''; end if;' in definition)=0 then
    raise exception 'Unexpected Blackjack wager validation';
  end if;
  changed:=replace(definition,
    'if amount not between 1 and 1000 then raise exception ''Bet must be between 1 and 1000 coins''; end if;',
    'if amount not between 1 and 10000 then raise exception ''Bet must be between 1 and 10,000 coins''; end if;');
  changed:=replace(changed,'where user_id=s.user_id and balance>=s.bet for update;','where user_id=s.user_id for update;');
  changed:=replace(changed,'if not found then raise exception ''A player has insufficient coins for their bet''; end if;','');
  if position('balance>=s.bet' in changed)>0 or position('insufficient coins for their bet' in changed)>0 then
    raise exception 'Could not remove Blackjack funds check';
  end if;
  execute changed;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_guard text;
begin
  definition:=pg_get_functiondef('public.bf_mini_lobby_before_stakes(text,jsonb)'::regprocedure);
  if (length(definition)-length(replace(definition,'bet not between 1 and 1000','')))/length('bet not between 1 and 1000')<>2 then
    raise exception 'Unexpected quick Blackjack wager checks';
  end if;
  changed:=replace(definition,'bet not between 1 and 1000','bet not between 1 and 10000');
  old_guard:=$old$if g='blackjack' and not exists(select 1 from public.bf_wallets where user_id=uid and balance>=bet) then raise exception 'Not enough coins for this wager';end if;$old$;
  if position(old_guard in changed)=0 then raise exception 'Could not find quick-match balance check'; end if;
  changed:=replace(changed,old_guard,'');
  changed:=replace(changed,' or (r.game=''blackjack'' and not exists(select 1 from public.bf_wallets where user_id=uid and balance>=bet))','');
  if position('balance>=bet' in changed)>0 then raise exception 'Could not remove quick Blackjack affordability check'; end if;
  execute changed;
end
$patch$;

-- New games spend opted-in shields even on a win; legacy started games keep
-- their original loss-only settlement. New wager losses can create full debt.
do $patch$
declare
  definition text;
  changed text;
  old_youknow text;
  new_youknow text;
  old_blackjack text;
  new_blackjack text;
  end_anchor text;
begin
  definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
  if position('amount:=greatest((result->>''coins'')::integer,-(SELECT balance FROM public.bf_wallets WHERE user_id=s.user_id));' in definition)=0 then
    raise exception 'Unexpected capped YouKnow loss calculation';
  end if;
  changed:=replace(definition,
    'amount:=greatest((result->>''coins'')::integer,-(SELECT balance FROM public.bf_wallets WHERE user_id=s.user_id));',
    'amount:=(result->>''coins'')::integer;');

  old_youknow:=$old$        IF outcome='loss' AND s.coin_shield_opt_in AND public.bf_coin_shield_consume(s.user_id,'mini:'||p_room::text||':'||s.user_id::text,
          jsonb_build_object('room_id',p_room,'game',r.game)) THEN
          protected:=greatest(0,-amount); IF amount<0 THEN amount:=0; END IF;
          result:=result||jsonb_build_object('coin_shield_used',true,'coins_protected',protected);
        END IF;$old$;
  new_youknow:=$new$        IF outcome='loss' AND (CASE
          WHEN s.coin_shields_used>0 THEN true
          WHEN s.coin_shield_opt_in THEN public.bf_coin_shield_consume(s.user_id,'mini:'||p_room::text||':'||s.user_id::text,
            jsonb_build_object('room_id',p_room,'game',r.game))
          ELSE false END) THEN
          protected:=greatest(0,-amount); IF amount<0 THEN amount:=0; END IF;
          result:=result||jsonb_build_object('coin_shield_used',true,
            'coin_shields_used',greatest(s.coin_shields_used,1),'coins_protected',protected);
        END IF;$new$;
  if position(old_youknow in changed)=0 then raise exception 'Could not find YouKnow shield settlement'; end if;
  changed:=replace(changed,old_youknow,new_youknow);

  old_blackjack:=$old$        IF r.game='blackjack' AND outcome='loss' AND coalesce(s.bet,0)>0
          AND s.coin_shield_opt_in AND public.bf_coin_shield_consume(s.user_id,'mini:'||p_room::text||':'||s.user_id::text,
            jsonb_build_object('room_id',p_room,'game',r.game)) THEN
          protected:=s.bet; amount:=s.bet;
          result:=result||jsonb_build_object('coin_shield_used',true,'coins_protected',protected);
          p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
            CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
              'coins',amount,'coin_shield_used',true,'coins_protected',protected) ELSE x END ORDER BY ord)
            FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
          PERFORM public.bf_credit_coins(s.user_id,'mini-shield:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'coin_shield_used',true,'coins_protected',protected));
        ELSIF amount>0 THEN
          PERFORM public.bf_credit_coins(s.user_id,'mini-result:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet));
        END IF;$old$;
  new_blackjack:=$new$        IF r.game='blackjack' AND outcome='loss' AND coalesce(s.bet,0)>0
          AND (CASE
            WHEN s.coin_shields_used>0 THEN true
            WHEN s.coin_shield_opt_in THEN public.bf_coin_shield_consume(s.user_id,'mini:'||p_room::text||':'||s.user_id::text,
              jsonb_build_object('room_id',p_room,'game',r.game))
            ELSE false END) THEN
          protected:=s.bet; amount:=s.bet;
          result:=result||jsonb_build_object('coin_shield_used',true,
            'coin_shields_used',greatest(s.coin_shields_used,1),'coins_protected',protected);
          p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
            CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
              'coins',amount,'coin_shield_used',true,'coin_shields_used',greatest(s.coin_shields_used,1),
              'coins_protected',protected) ELSE x END ORDER BY ord)
            FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
          PERFORM public.bf_credit_coins(s.user_id,'mini-shield:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'coin_shield_used',true,
              'coin_shields_used',greatest(s.coin_shields_used,1),'coins_protected',protected));
        ELSIF amount>0 THEN
          PERFORM public.bf_credit_coins(s.user_id,'mini-result:'||p_room,'minigame',amount,
            jsonb_build_object('room_id',p_room,'game',r.game,'outcome',outcome,'bet',s.bet));
        END IF;$new$;
  if position(old_blackjack in changed)=0 then raise exception 'Could not find Blackjack shield settlement'; end if;
  changed:=replace(changed,old_blackjack,new_blackjack);

  end_anchor:=$anchor$    END LOOP;
  END IF;
  UPDATE public.bf_mini_rooms SET state=p_state,$anchor$;
  if position(end_anchor in changed)=0 then raise exception 'Could not find minigame result loop end'; end if;
  changed:=replace(changed,end_anchor,$replace$      IF s.coin_shields_used>0 THEN
        p_state:=jsonb_set(p_state,'{results}',(SELECT jsonb_agg(
          CASE WHEN (x->>'seat')::integer=s.seat THEN x||jsonb_build_object(
            'coin_shield_used',true,'coin_shields_used',s.coin_shields_used,
            'coins_protected',coalesce((x->>'coins_protected')::integer,0)) ELSE x END ORDER BY ord)
          FROM jsonb_array_elements(p_state->'results') WITH ORDINALITY d(x,ord)));
      END IF;
    END LOOP;
  END IF;
  UPDATE public.bf_mini_rooms SET state=p_state,$replace$);
  execute changed;
end
$patch$;

-- Extend the Pit's wager range, optional shield charge, and loss protection.
do $patch$
declare
  definition text;
  changed text;
  old_guard text;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  if position('wager not between 1 and 1000' in definition)=0
     or position('if bal-loss_amount < -2000 then' in definition)=0 then
    raise exception 'Unexpected Gladiator Pit wager or debt validation';
  end if;
  changed:=replace(definition,'wager not between 1 and 1000','wager not between 1 and 10000');
  old_guard:=$old$  if bal-loss_amount < -2000 then raise exception 'This bet would take your balance below the -2,000 coin limit';end if;$old$;
  if position(old_guard in changed)=0 then raise exception 'Could not find Gladiator Pit debt floor'; end if;
  changed:=replace(changed,old_guard,'');
  changed:=replace(changed,'        bal bigint;profit_milli integer;profit_amount integer;loss_amount integer;result_value jsonb;wallet_event text;target_bet_id uuid;',
    '        bal bigint;profit_milli integer;profit_amount integer;loss_amount integer;result_value jsonb;wallet_event text;target_bet_id uuid;use_shield boolean:=false;shield_count integer:=0;');
  if position('use_shield boolean' in changed)=0 then raise exception 'Could not add Gladiator Shield variables'; end if;
  changed:=replace(changed,
    '  wager:=(p_payload->>''wager'')::integer;identity:=p_payload->>''fighter_identity'';',
    '  wager:=(p_payload->>''wager'')::integer;identity:=p_payload->>''fighter_identity'';use_shield:=coalesce((p_payload->>''use_coin_shield'')::boolean,false);');
  if position('use_shield:=coalesce' in changed)=0 then raise exception 'Could not read Gladiator Shield choice'; end if;
  old_guard:=$old$  insert into public.bf_gladiator_bets(fight_id,user_id,fighter_identity,wager,profit_multiplier_milli,profit_at_risk)
   values(f.id,uid,identity,wager,profit_milli,profit_amount) returning * into b;
  wallet_event:='gladiator-bet:'||b.id;$old$;
  if position(old_guard in changed)=0 then raise exception 'Could not find Gladiator Pit bet insertion'; end if;
  changed:=replace(changed,old_guard,$new$  insert into public.bf_gladiator_bets(fight_id,user_id,fighter_identity,wager,profit_multiplier_milli,profit_at_risk)
   values(f.id,uid,identity,wager,profit_milli,profit_amount) returning * into b;
  if use_shield then
   shield_count:=greatest(1,ceil(wager::numeric/1000)::integer);
   if not public.bf_coin_shield_consume_many(uid,'gladiator-bet:'||b.id::text||':shields',shield_count,
     jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',wager,'reason','pit_bet')) then
    raise exception 'You do not have enough Coin Shields for this bet';
   end if;
   update public.bf_gladiator_bets set coin_shields_used=shield_count where id=b.id;
   b.coin_shields_used:=shield_count;
  end if;
  wallet_event:='gladiator-bet:'||b.id;$new$);
  changed:=replace(changed,
    'result_value:=jsonb_build_object(''fight_id'',f.id,''bet_id'',b.id,''wager'',wager,',
    'result_value:=jsonb_build_object(''fight_id'',f.id,''bet_id'',b.id,''wager'',wager,''coin_shields_used'',b.coin_shields_used,');
  old_guard:=$old$  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund'));
  result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
$old$;
  if position(old_guard in changed)=0 then raise exception 'Could not find Pit cancellation refund'; end if;
  changed:=replace(changed,old_guard,$new$  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund'));
  if b.coin_shields_used>0 then
   perform public.bf_coin_shield_refund_many(uid,'gladiator-cancel:'||b.id::text||':shields',b.coin_shields_used,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'reason','pit_bet_cancelled'));
  end if;
  result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
$new$);
  execute changed;
end
$patch$;

do $patch$
declare
  definition text;
  changed text;
  old_loss text;
  old_loss_body text;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);
  old_loss:=$old$   else
    update public.bf_gladiator_bets set status='lost',account_xp=100,settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;
    update public.profiles set total_xp=total_xp+100 where id=bet_row.user_id;
   end if;$old$;
  if position(old_loss in definition)=0 then raise exception 'Could not find Gladiator Pit loss settlement'; end if;
  changed:=replace(definition,old_loss,$new$   else
    update public.bf_gladiator_bets set status='lost',account_xp=100,settled_at=now_at,loss_accepted_at=now_at where id=bet_row.id;
    if bet_row.coin_shields_used>0 then
     perform public.bf_credit_coins(bet_row.user_id,'gladiator-shield-loss:'||bet_row.id::text,'minigame',
      bet_row.wager+bet_row.profit_at_risk,jsonb_build_object('fight_id',old.id,'bet_id',bet_row.id,
       'coin_shields_used',bet_row.coin_shields_used,'coins_protected',bet_row.wager+bet_row.profit_at_risk));
    end if;
    update public.profiles set total_xp=total_xp+100 where id=bet_row.user_id;
   end if;$new$);
  changed:=replace(changed,
    '          ||'' coins and 250 account XP.''',
    '          ||'' coins and 250 account XP.''||case when bet_row.coin_shields_used>0 then '' Coin Shields spent: ''||bet_row.coin_shields_used::text||''.'' else '''' end');
  old_loss_body:=$old$        else 'Your fighter lost. '
          ||(bet_row.wager+bet_row.profit_at_risk)::text
          ||' coins were deducted for the wager and potential profit. Your balance may be negative. The loss was automatically applied when the fight settled; no acceptance is needed. You received 100 account XP. Visit the Gladiator Pit to review the result.'$old$;
  if position(old_loss_body in changed)=0 then raise exception 'Could not find the Pit loss Inbox message'; end if;
  changed:=replace(changed,old_loss_body,$new$        else case when bet_row.coin_shields_used>0 then
          'Your fighter lost. '||bet_row.coin_shields_used::text||' Coin Shields were spent and protected you from '
            ||(bet_row.wager+bet_row.profit_at_risk)::text||' coins of loss. You received 100 account XP. Visit the Gladiator Pit to review the result.'
          else 'Your fighter lost. '
            ||(bet_row.wager+bet_row.profit_at_risk)::text
            ||' coins were deducted for the wager and potential profit. Your balance may be negative. The loss was automatically applied when the fight settled; no acceptance is needed. You received 100 account XP. Visit the Gladiator Pit to review the result.'
          end$new$);
  changed:=replace(changed,
    '''wager'',bet_row.wager,''profit_at_risk'',bet_row.profit_at_risk,',
    '''wager'',bet_row.wager,''profit_at_risk'',bet_row.profit_at_risk,''coin_shields_used'',bet_row.coin_shields_used,''coins_protected'',case when bet_row.coin_shields_used>0 then bet_row.wager+bet_row.profit_at_risk else 0 end,');
  execute changed;
end
$patch$;

-- Include the number of shields used in the Pit state/history payloads.
do $patch$
declare
  definition text;
  changed text;
  anchor text;
begin
  definition:=pg_get_functiondef('public.bf_gladiator_state()'::regprocedure);
  anchor:='''profit_at_risk'',b.profit_at_risk,';
  if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>2 then
    raise exception 'Unexpected Gladiator state/history shield fields';
  end if;
  changed:=replace(definition,anchor,anchor||'''coin_shields_used'',b.coin_shields_used,');
  execute changed;
end
$patch$;

notify pgrst, 'reload schema';
commit;
