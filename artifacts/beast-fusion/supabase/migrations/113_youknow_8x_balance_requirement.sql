begin;

-- 8x is a high-stakes YouKnow option. Enforce eligibility inside the
-- authenticated lobby RPC so direct API requests cannot bypass the UI.
do $$
declare
  definition text;
  anchor text;
begin
  definition := pg_get_functiondef('public.bf_mini_lobby(text,jsonb)'::regprocedure);
  anchor := '   update public.bf_mini_seats set coin_multiplier=multiplier where room_id=rid and seat=s.seat;';
  if definition is null or position(anchor in definition)=0 then
    raise exception 'Could not find the expected YouKnow stake update in bf_mini_lobby';
  end if;

  definition := replace(definition, anchor, $patch$
   if multiplier=8 then
    perform 1 from public.bf_wallets where user_id=uid and balance>=1000 for update;
    if not found then raise exception '8x YouKnow requires at least 1,000 coins in your account';end if;
   end if;
$patch$||anchor);

  anchor := ' return rid;';
  if position(anchor in definition)=0 then
    raise exception 'Could not find the return point in bf_mini_lobby';
  end if;
  definition := replace(definition, anchor, $patch$
 if p_action='ready' then
  select * into r from public.bf_mini_rooms where id=rid;
  select * into s from public.bf_mini_seats where room_id=rid and user_id=uid and not is_bot and not forfeited;
  if r.game='youknow' and s.coin_multiplier=8 then
   perform 1 from public.bf_wallets where user_id=uid and balance>=1000 for update;
   if not found then raise exception '8x YouKnow requires at least 1,000 coins in your account';end if;
  end if;
 elsif p_action='start' then
  perform 1 from public.bf_wallets w
   join public.bf_mini_seats ss on ss.user_id=w.user_id
   join public.bf_mini_rooms rr on rr.id=ss.room_id
   where rr.id=rid and rr.game='youknow' and not ss.is_bot and ss.coin_multiplier=8
   order by w.user_id for update of w;
  if exists(
   select 1 from public.bf_mini_rooms rr
   join public.bf_mini_seats ss on ss.room_id=rr.id
   where rr.id=rid and rr.game='youknow' and not ss.is_bot and ss.coin_multiplier=8
    and not exists(select 1 from public.bf_wallets w where w.user_id=ss.user_id and w.balance>=1000)
  ) then raise exception 'Every player using 8x YouKnow must have at least 1,000 coins';end if;
 end if;
$patch$||anchor);
  execute definition;

  -- Quick-match rooms may start from the server worker rather than the lobby
  -- RPC. If a player's balance fell while queued, unset readiness so the
  -- underfunded 8x seat cannot be started automatically.
  definition := pg_get_functiondef('public.bf_mini_quick_start(uuid,boolean)'::regprocedure);
  anchor := ' if exists(select 1 from public.bf_mini_seats where room_id=r.id and not ready) then return false;end if;';
  if definition is null or position(anchor in definition)=0 then
    raise exception 'Could not find the expected quick-match readiness check';
  end if;
  definition := replace(definition, anchor, $patch$
 if r.game='youknow' then
  perform 1 from public.bf_wallets w
   join public.bf_mini_seats s on s.user_id=w.user_id
   where s.room_id=r.id and not s.is_bot and s.coin_multiplier=8
   order by w.user_id for update of w;
  update public.bf_mini_seats s set ready=false
   where s.room_id=r.id and s.ready and not s.is_bot and s.coin_multiplier=8
    and not exists(select 1 from public.bf_wallets w where w.user_id=s.user_id and w.balance>=1000);
  get diagnostics n=row_count;
  if n>0 then
   update public.bf_mini_rooms set version=version+1,updated_at=clock_timestamp() where id=r.id;
   insert into public.bf_mini_events(room_id,version) select id,version from public.bf_mini_rooms where id=r.id;
  end if;
 end if;
$patch$||anchor);
  execute definition;
end;
$$;

notify pgrst,'reload schema';
commit;
