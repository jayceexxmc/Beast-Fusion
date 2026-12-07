begin;

-- A full Pit loss is reserved up front. A player may cover the wager but
-- not the potential-profit portion, so keep the wallet valid down to the
-- maximum reachable balance: 3,000 wager + 18,000 potential-profit reserve.
alter table public.bf_wallets drop constraint if exists bf_wallets_balance_check;
alter table public.bf_wallets add constraint bf_wallets_balance_check check (balance >= -18000);

alter table public.bf_gladiator_bets
  add column if not exists reward_claimed_at timestamptz,
  add column if not exists loss_accepted_at timestamptz;

-- Earlier Pit wins already paid coins and XP at settlement. Do not offer
-- these historical rewards again; older losses are already settled too.
update public.bf_gladiator_bets
set reward_claimed_at = settled_at
where status = 'won' and reward_claimed_at is null;
update public.bf_gladiator_bets
set loss_accepted_at = settled_at
where status = 'lost' and loss_accepted_at is null;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check
  check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends', '/ranked#custom-card')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
    or action_path ~ '^/minigames/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/gladiator-pit[?]bet=[0-9a-f-]{36}$'
  );

do $migration$
declare
  src text;
  old text;
  new text;
begin
  -- Require only the wager up front. Reserving wager plus potential profit
  -- may take a player's balance below zero, within the wallet's bounded limit.
  src := pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old := $old$  if bal<loss_amount then raise exception 'Not enough coins to cover the wager and potential loss of % coins',loss_amount;end if;$old$;
  new := $new$  if bal<wager then raise exception 'You need at least % coins for this wager',wager;end if;$new$;
  if position(old in src) = 0 then raise exception 'Could not find the Gladiator Pit balance check'; end if;
  src := replace(src, old, new);

  old := ' if p_action not in(''bet'',''cancel'') then raise exception ''Unknown Gladiator Pit action'';end if;';
  new := ' if p_action not in(''bet'',''cancel'',''claim'',''accept_loss'') then raise exception ''Unknown Gladiator Pit action'';end if;';
  if position(old in src) = 0 then raise exception 'Could not find the Gladiator Pit action allowlist'; end if;
  src := replace(src, old, new);

  old := $old$ else
  target_bet_id:=nullif(p_payload->>'bet_id','')::uuid;
  select * into b from public.bf_gladiator_bets where id=target_bet_id and user_id=uid for update;
  if b.id is null or b.status<>'open' then raise exception 'This bet can no longer be cancelled';end if;
  select * into f from public.bf_gladiator_fights where id=b.fight_id for update;
  if f.status<>'open' or f.hour_start+interval '1 hour'<=clock_timestamp() then raise exception 'Betting is closed for this fight';end if;
  update public.bf_gladiator_bets set status='cancelled',settled_at=clock_timestamp() where id=b.id;
  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund'));
  result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
   'profit_at_risk',b.profit_at_risk,'refund_total',b.wager+b.profit_at_risk,'status','cancelled');$old$;
  new := $new$ elsif p_action='cancel' then
  target_bet_id:=nullif(p_payload->>'bet_id','')::uuid;
  select * into b from public.bf_gladiator_bets where id=target_bet_id and user_id=uid for update;
  if b.id is null or b.status<>'open' then raise exception 'This bet can no longer be cancelled';end if;
  select * into f from public.bf_gladiator_fights where id=b.fight_id for update;
  if f.status<>'open' or f.hour_start+interval '1 hour'<=clock_timestamp() then raise exception 'Betting is closed for this fight';end if;
  update public.bf_gladiator_bets set status='cancelled',settled_at=clock_timestamp() where id=b.id;
  perform public.bf_credit_coins(uid,'gladiator-refund:'||b.id,'minigame',b.wager+b.profit_at_risk,
    jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
     'profit_at_risk',b.profit_at_risk,'reward','gladiator_bet_refund'));
  result_value:=jsonb_build_object('fight_id',f.id,'bet_id',b.id,'wager',b.wager,
   'profit_at_risk',b.profit_at_risk,'refund_total',b.wager+b.profit_at_risk,'status','cancelled');
 elsif p_action='claim' then
   target_bet_id:=nullif(p_payload->>'bet_id','')::uuid;
   select * into b from public.bf_gladiator_bets where id=target_bet_id and user_id=uid for update;
   if b.id is null or b.status<>'won' then raise exception 'This Gladiator Pit reward is not ready';end if;
   if b.reward_claimed_at is not null then raise exception 'This Gladiator Pit reward was already collected';end if;
   perform public.bf_credit_coins(uid,'gladiator-win:'||b.id,'minigame',
     b.wager+b.profit+b.profit_at_risk,
     jsonb_build_object('fight_id',b.fight_id,'bet_id',b.id,'wager',b.wager,
       'profit',b.profit,'profit_at_risk',b.profit_at_risk,'reward','gladiator_pit'));
   update public.profiles set total_xp=total_xp+100 where id=uid;
   update public.bf_gladiator_bets set reward_claimed_at=clock_timestamp() where id=b.id;
   result_value:=jsonb_build_object('bet_id',b.id,'coins',b.wager+b.profit+b.profit_at_risk,
     'account_xp',100,'status','claimed');
  elsif p_action='accept_loss' then
   target_bet_id:=nullif(p_payload->>'bet_id','')::uuid;
   select * into b from public.bf_gladiator_bets where id=target_bet_id and user_id=uid for update;
   if b.id is null or b.status<>'lost' then raise exception 'This Gladiator Pit loss is not ready to accept';end if;
   if b.loss_accepted_at is not null then raise exception 'This Gladiator Pit loss was already accepted';end if;
   update public.bf_gladiator_bets set loss_accepted_at=clock_timestamp() where id=b.id;
   result_value:=jsonb_build_object('bet_id',b.id,'loss_total',b.wager+b.profit_at_risk,'status','accepted');
  else raise exception 'Unknown Gladiator Pit action';$new$;
  if position(old in src) = 0 then raise exception 'Could not find the Gladiator Pit cancellation branch'; end if;
  src := replace(src, old, new);
  execute src;

  -- Winning coins and XP are now paid exactly once when the player collects
  -- the result in the Pit. Preserve account_xp=100 as the pending reward amount.
  src := pg_get_functiondef('public.bf_gladiator_advance()'::regprocedure);
  old := $regex$    perform public.bf_credit_coins\(bet_row.user_id,'gladiator-win:'\|\|bet_row.id,'minigame',[^;]+;[[:space:]]*update public.profiles set total_xp=total_xp\+100 where id=bet_row.user_id;$regex$;
  new := regexp_replace(src, old, '', '');
  if new = src then raise exception 'Could not find the Gladiator Pit win payout branch'; end if;
  src := new;

  old := $old$   else
    update public.bf_gladiator_bets set status='lost',settled_at=now_at where id=bet_row.id;
   end if;
  end loop;$old$;
  new := $new$   else
    update public.bf_gladiator_bets set status='lost',settled_at=now_at where id=bet_row.id;
   end if;

    insert into public.bf_inbox_messages(id,sender_name,request_id,audience,target_id,title,body,gifts,request_payload,action_path)
    values(
      md5('gladiator-pit-result:'||bet_row.id::text)::uuid,'Gladiator Pit',
      md5('gladiator-pit-result:'||bet_row.id::text)::uuid,'player',bet_row.user_id,
      case when bet_row.fighter_identity=winner then 'Gladiator Pit win — reward ready' else 'Gladiator Pit loss — acknowledge result' end,
      case when bet_row.fighter_identity=winner
        then 'Your fighter won. Visit the Gladiator Pit to collect '
          ||(bet_row.wager+profit_amount+bet_row.profit_at_risk)::text
          ||' coins and 100 account XP.'
        else 'Your fighter lost. '
          ||(bet_row.wager+bet_row.profit_at_risk)::text
          ||' coins were deducted for the wager and potential profit. Your balance may be negative. Visit the Gladiator Pit to acknowledge the result.'
      end,
      '[]'::jsonb,
      jsonb_build_object('kind','gladiator_pit_result','bet_id',bet_row.id,
        'result',case when bet_row.fighter_identity=winner then 'won' else 'lost' end,
        'wager',bet_row.wager,'profit_at_risk',bet_row.profit_at_risk),
      '/minigames/gladiator-pit?bet='||bet_row.id::text
    ) on conflict(id) do nothing;
    insert into public.bf_inbox_recipients(user_id,message_id,claimed_at)
      values(bet_row.user_id,md5('gladiator-pit-result:'||bet_row.id::text)::uuid,clock_timestamp())
      on conflict do nothing;
  end loop;$new$;
  if position(old in src) = 0 then raise exception 'Could not find the Gladiator Pit settlement loop'; end if;
  src := replace(src, old, new);
  execute src;

  src := pg_get_functiondef('public.bf_gladiator_state()'::regprocedure);
  old := '''account_xp'',b.account_xp,';
  new := '''account_xp'',b.account_xp,''reward_claimed_at'',b.reward_claimed_at,''loss_accepted_at'',b.loss_accepted_at,';
  if length(src)-length(replace(src,old,'')) <> length(old)*2 then
    raise exception 'Expected the Gladiator Pit state and history reward fields';
  end if;
  src := replace(src, old, new);

  old := $old$from (select * from public.bf_gladiator_bets where user_id=uid order by created_at desc limit 20)b
 join public.bf_gladiator_fights g on g.id=b.fight_id;$old$;
  new := $new$from public.bf_gladiator_bets b
  join public.bf_gladiator_fights g on g.id=b.fight_id
  where b.user_id=uid and (
    b.status='open'
    or (b.status='won' and b.reward_claimed_at is null)
    or (b.status='lost' and b.loss_accepted_at is null)
    or b.id in (select recent.id from public.bf_gladiator_bets recent
      where recent.user_id=uid order by recent.created_at desc limit 20)
  );$new$;
  if position(old in src) = 0 then raise exception 'Could not find the Gladiator Pit history window'; end if;
  src := replace(src, old, new);
  execute src;
end
$migration$;

notify pgrst, 'reload schema';
commit;
