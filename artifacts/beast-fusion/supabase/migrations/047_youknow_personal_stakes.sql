begin;
alter table public.bf_mini_seats add column coin_multiplier smallint not null default 1
 check(coin_multiplier in(1,2,4,8));
alter function public.bf_mini_lobby(text,jsonb) rename to bf_mini_lobby_before_stakes;
revoke all on function public.bf_mini_lobby_before_stakes(text,jsonb) from public,anon,authenticated;
create function public.bf_mini_lobby(p_action text,p_payload jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();rid uuid;r public.bf_mini_rooms;s public.bf_mini_seats;
 multiplier integer;previous_room uuid;previous_ready boolean;previous_multiplier integer;
begin
 if uid is null then raise exception 'Sign in required';end if;
 if p_payload?'coin_multiplier' then
  if coalesce(p_payload->>'coin_multiplier','') not in('1','2','4','8') then
   raise exception 'Choose 1x, 2x, 4x or 8x coin stakes';
  end if;
  multiplier:=(p_payload->>'coin_multiplier')::integer;
  if p_action not in('create','create_public','join','join_public','quick_match','ready','set_stakes') then
   raise exception 'Coin stakes can only be selected before readiness';
  end if;
 end if;
 -- Preserve the readiness lock for duplicate queue entries and repeated ready
 -- requests. New queue membership can choose stakes atomically with auto-ready.
 select ss.room_id,ss.ready,ss.coin_multiplier into previous_room,previous_ready,previous_multiplier
 from public.bf_mini_seats ss join public.bf_mini_rooms rr on rr.id=ss.room_id
 where ss.user_id=uid and not ss.forfeited and rr.status in('waiting','preparing','active')
 and rr.expires_at>clock_timestamp() order by rr.created_at desc limit 1;
 if p_action='set_stakes' then
  if multiplier is null then raise exception 'Choose your coin stakes';end if;
  rid:=(p_payload->>'room_id')::uuid;
 else
  rid:=public.bf_mini_lobby_before_stakes(p_action,p_payload);
 end if;
 if multiplier is not null then
  select * into r from public.bf_mini_rooms where id=rid for update;
  select * into s from public.bf_mini_seats where room_id=rid and user_id=uid and not is_bot and not forfeited for update;
  if s.room_id is null then raise exception 'Join this table before choosing stakes';end if;
  if r.game='youknow' then
   if r.status<>'waiting' or (previous_room=rid and previous_ready and multiplier<>previous_multiplier)
    or (p_action='set_stakes' and s.ready) then raise exception 'Coin stakes are locked once you are ready or the game starts';end if;
   update public.bf_mini_seats set coin_multiplier=multiplier where room_id=rid and seat=s.seat;
  elsif p_action='set_stakes' then raise exception 'Personal coin stakes are for YouKnow only';
  end if;
 end if;
 return rid;
end $$;
revoke all on function public.bf_mini_lobby(text,jsonb) from public,anon;
grant execute on function public.bf_mini_lobby(text,jsonb) to authenticated;
-- Results are first computed from unscaled hand values. Scaling afterward
-- prevents one participant's choice from influencing another's base reward.
do $$
declare definition text;anchor text;
begin
 definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
 anchor:='-- Real bots have no wallet; leaving forfeits gains, never an owed loss.';
 if position(anchor in definition)=0 then raise exception 'Unexpected YouKnow settlement';end if;
 definition:=replace(definition,anchor,$patch$
      p_state:=jsonb_set(p_state,'{results}',(select jsonb_agg(
       x||jsonb_build_object('coin_multiplier',seat_row.coin_multiplier,
         'base_scored_coins',(x->>'coins')::integer,
         'coins',(x->>'coins')::integer*seat_row.coin_multiplier,
         'scored_coins',(x->>'scored_coins')::integer*seat_row.coin_multiplier) order by ord)
       from jsonb_array_elements(p_state->'results') with ordinality d(x,ord)
       join public.bf_mini_seats seat_row on seat_row.room_id=p_room and seat_row.seat=(x->>'seat')::integer));
      $patch$||anchor);
 definition:=replace(definition,'''mode'',r.mode));',
  '''mode'',r.mode,''coin_multiplier'',s.coin_multiplier,''base_scored_coins'',result->''base_scored_coins''));');
 execute definition;
end $$;
notify pgrst,'reload schema';
commit;
