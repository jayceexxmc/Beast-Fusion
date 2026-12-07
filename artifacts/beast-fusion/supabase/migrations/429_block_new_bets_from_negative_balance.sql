begin;
set local lock_timeout='5s';

do $migration$
declare
  definition text;
  old_ready text;
  new_ready text;
  old_start text;
  new_start text;
  old_wallet_lock text;
  new_wallet_lock text;
begin
  definition:=pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);

  old_ready:=$old$
        amount:=coalesce((p_payload->>'bet')::integer,s.bet);
        if amount not between 1 and 10000 then raise exception 'Bet must be between 1 and 10,000 coins'; end if;
        update public.bf_mini_seats set ready=true,bet=amount where room_id=rid and user_id=uid;
$old$;
  new_ready:=$new$
        amount:=coalesce((p_payload->>'bet')::integer,s.bet);
        if amount not between 1 and 10000 then raise exception 'Bet must be between 1 and 10,000 coins'; end if;
        if r.game in('youknow','blackjack') then
          insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
          perform 1 from public.bf_wallets where user_id=uid for update;
          if exists(select 1 from public.bf_wallets where user_id=uid and balance<0) then
            raise exception 'A negative coin balance prevents a new bet; bring your balance to zero or higher first';
          end if;
        end if;
        update public.bf_mini_seats set ready=true,bet=amount where room_id=rid and user_id=uid;
$new$;
  if position(old_ready in definition)=0 then
    raise exception 'Could not locate the minigame ready wager block';
  end if;
  definition:=replace(definition,old_ready,new_ready);

  old_start:=$old$        if r.host_id<>uid then raise exception 'Only the host can start'; end if;$old$;
  new_start:=$new$        if r.host_id<>uid then raise exception 'Only the host can start'; end if;
        if r.game in('youknow','blackjack') then
          insert into public.bf_wallets(user_id)
          select seatrow.user_id
          from public.bf_mini_seats seatrow
          where seatrow.room_id=rid and not seatrow.is_bot and not seatrow.forfeited
            and seatrow.user_id is not null
          on conflict(user_id) do nothing;
          perform 1
          from public.bf_wallets w
          join public.bf_mini_seats seatrow on seatrow.user_id=w.user_id
          where seatrow.room_id=rid and not seatrow.is_bot and not seatrow.forfeited
          order by w.user_id
          for update of w;
          if exists(
            select 1
            from public.bf_wallets w
            join public.bf_mini_seats seatrow on seatrow.user_id=w.user_id
            where seatrow.room_id=rid and not seatrow.is_bot and not seatrow.forfeited
              and w.balance<0
          ) then
            raise exception 'Every player must have a nonnegative coin balance before the bet can start';
          end if;
        end if;$new$;
  if position(old_start in definition)=0 then
    raise exception 'Could not locate the minigame start wager block';
  end if;
  definition:=replace(definition,old_start,new_start);
  execute definition;

  definition:=pg_get_functiondef('public.bf_gladiator_action(text,jsonb)'::regprocedure);
  old_wallet_lock:=$old$  select balance into bal from public.bf_wallets where user_id=uid for update;$old$;
  new_wallet_lock:=$new$  select balance into bal from public.bf_wallets where user_id=uid for update;
  if bal<0 then
    raise exception 'A negative coin balance prevents a new bet; bring your balance to zero or higher first';
  end if;$new$;
  if position(old_wallet_lock in definition)=0 then
    raise exception 'Could not locate the Gladiator Pit wallet lock';
  end if;
  definition:=replace(definition,old_wallet_lock,new_wallet_lock);
  execute definition;
end
$migration$;

commit;
