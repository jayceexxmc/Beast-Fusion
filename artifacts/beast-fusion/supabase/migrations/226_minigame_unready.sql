begin;
set local lock_timeout='5s';

do $$
declare
  body text;
  old_branch text;
  new_branch text;
begin
  body:=pg_get_functiondef('public.bf_mini_lobby_core(text,jsonb)'::regprocedure);
  old_branch:=$old$
      if p_action='ready' then
        amount:=coalesce((p_payload->>'bet')::integer,s.bet);
        if amount not between 1 and 1000 then raise exception 'Bet must be between 1 and 1000 coins'; end if;
        update public.bf_mini_seats set ready=true,bet=amount where room_id=rid and user_id=uid;
      elsif p_action='fill_bots' then
$old$;
  new_branch:=$new$
      if p_action='ready' then
        amount:=coalesce((p_payload->>'bet')::integer,s.bet);
        if amount not between 1 and 1000 then raise exception 'Bet must be between 1 and 1000 coins'; end if;
        update public.bf_mini_seats set ready=true,bet=amount where room_id=rid and user_id=uid;
      elsif p_action='unready' then
        if r.game not in('youknow','blackjack') then
          raise exception 'Unready is available only in YouKnow and Blackjack';
        end if;
        if s.is_bot or s.forfeited or not s.ready then
          raise exception 'You are not currently ready';
        end if;
        update public.bf_mini_seats set ready=false,coin_shield_opt_in=false
          where room_id=rid and user_id=uid and not is_bot and not forfeited;
      elsif p_action='fill_bots' then
$new$;
  if strpos(body,old_branch)=0 then
    raise exception 'Unexpected minigame lobby core; readiness branch not found';
  end if;
  execute replace(body,old_branch,new_branch);
end
$$;

notify pgrst,'reload schema';
commit;
