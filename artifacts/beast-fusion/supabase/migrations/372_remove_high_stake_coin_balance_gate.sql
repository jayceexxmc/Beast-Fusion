BEGIN;
SET LOCAL search_path = public, pg_temp;

DO $migration$
DECLARE
  definition text;
  old_stake_gate text;
  old_ready_gate text;
  old_start_gate text;
  old_quick_start_gate text;
BEGIN
  definition := pg_get_functiondef('public.bf_mini_lobby_before_shield_opt_in(text,jsonb)'::regprocedure);

  old_stake_gate := $stake$if multiplier in(8,10,30) then
    perform 1 from public.bf_wallets where user_id=uid and balance>=500 for update;
    if not found then raise exception 'Higher-stakes YouKnow options require at least 500 coins in your account';end if;
   end if;$stake$;
  IF position(old_stake_gate in definition)=0 THEN
    RAISE EXCEPTION 'Could not locate the YouKnow stake selection balance gate';
  END IF;
  definition := replace(definition,old_stake_gate,'-- Higher YouKnow multipliers may be used with any wallet balance.');

  old_ready_gate := $ready$if r.game='youknow' and s.coin_multiplier in(8,10,30) then
   perform 1 from public.bf_wallets where user_id=uid and balance>=500 for update;
   if not found then raise exception 'Higher-stakes YouKnow options require at least 500 coins in your account';end if;
  end if;$ready$;
  IF position(old_ready_gate in definition)=0 THEN
    RAISE EXCEPTION 'Could not locate the YouKnow ready balance gate';
  END IF;
  definition := replace(definition,old_ready_gate,'-- Starting a higher multiplier can take a wallet below zero.');

  old_start_gate := $start$perform 1 from public.bf_wallets w
   join public.bf_mini_seats ss on ss.user_id=w.user_id
   join public.bf_mini_rooms rr on rr.id=ss.room_id
   where rr.id=rid and rr.game='youknow' and not ss.is_bot and ss.coin_multiplier in(8,10,30)
   order by w.user_id for update of w;
  if exists(
   select 1 from public.bf_mini_rooms rr
   join public.bf_mini_seats ss on ss.room_id=rr.id
   where rr.id=rid and rr.game='youknow' and not ss.is_bot and ss.coin_multiplier in(8,10,30)
    and not exists(select 1 from public.bf_wallets w where w.user_id=ss.user_id and w.balance>=500)
  ) then raise exception 'Every player using an 8x or 10x YouKnow stake must have at least 500 coins';end if;$start$;
  IF position(old_start_gate in definition)=0 THEN
    RAISE EXCEPTION 'Could not locate the YouKnow start balance gate';
  END IF;
  definition := replace(definition,old_start_gate,'-- No balance floor is applied to higher YouKnow multipliers.');

  IF position('balance>=500' in definition)>0 THEN
    RAISE EXCEPTION 'A YouKnow balance floor remains after removing the stake gates';
  END IF;
  EXECUTE definition;

  definition := pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  old_quick_start_gate := $quick$if r.game='youknow' then
  perform 1 from public.bf_wallets w
   join public.bf_mini_seats s on s.user_id=w.user_id
   where s.room_id=r.id and not s.is_bot and s.coin_multiplier in(8,10,30)
   order by w.user_id for update of w;
  update public.bf_mini_seats s set ready=false
   where s.room_id=r.id and s.ready and not s.is_bot and s.coin_multiplier in(8,10,30)
    and not exists(select 1 from public.bf_wallets w where w.user_id=s.user_id and w.balance>=500);
  get diagnostics n=row_count;
  if n>0 then
   update public.bf_mini_rooms set version=version+1,updated_at=clock_timestamp() where id=r.id;
   insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=r.id;
  end if;
 end if;$quick$;
  IF position(old_quick_start_gate in definition)=0 THEN
    RAISE EXCEPTION 'Could not locate the quick-match YouKnow balance gate';
  END IF;
  definition := replace(definition,old_quick_start_gate,'-- Quick matches do not require a positive balance for YouKnow stakes.');
  IF position('balance>=500' in definition)>0 THEN
    RAISE EXCEPTION 'A quick-match YouKnow balance floor remains after removing the gate';
  END IF;
  EXECUTE definition;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
