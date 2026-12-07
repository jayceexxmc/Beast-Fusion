begin;
set local lock_timeout='5s';
alter table public.bf_mini_seats add column coin_shield_opt_in boolean not null default false;

create function public.bf_mini_shield_inventory() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 return coalesce((select balance from public.bf_coin_shields where user_id=auth.uid()),0);
end $$;
revoke all on function public.bf_mini_shield_inventory() from public,anon;
grant execute on function public.bf_mini_shield_inventory() to authenticated;

create function public.bf_mini_reset_shield_consent() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
 if new.user_id is distinct from old.user_id or new.room_id is distinct from old.room_id
  or (old.ready and not new.ready) then new.coin_shield_opt_in:=false;end if;
 return new;
end $$;
revoke all on function public.bf_mini_reset_shield_consent() from public,anon,authenticated;
create trigger bf_mini_reset_shield_consent before update on public.bf_mini_seats
for each row execute function public.bf_mini_reset_shield_consent();

alter function public.bf_mini_lobby(text,jsonb) rename to bf_mini_lobby_before_shield_opt_in;
revoke all on function public.bf_mini_lobby_before_shield_opt_in(text,jsonb) from public,anon,authenticated;
create function public.bf_mini_lobby(p_action text,p_payload jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare rid uuid;enabled boolean:=false;game_value text;available integer;
begin
 if p_action='ready' then enabled:=coalesce((p_payload->>'use_coin_shield')::boolean,false);end if;
 rid:=public.bf_mini_lobby_before_shield_opt_in(p_action,p_payload);
 if p_action='ready' then
  select game into game_value from public.bf_mini_rooms where id=rid;
  if enabled then
   if game_value not in('youknow','blackjack') then raise exception 'Coin Shields are only available for YouKnow and Blackjack';end if;
   select balance into available from public.bf_coin_shields where user_id=auth.uid() for update;
   if coalesce(available,0)<1 then raise exception 'You do not have a Coin Shield available';end if;
  end if;
  update public.bf_mini_seats set coin_shield_opt_in=enabled
   where room_id=rid and user_id=auth.uid() and not is_bot;
 end if;
 return rid;
end $$;
revoke all on function public.bf_mini_lobby(text,jsonb) from public,anon;
grant execute on function public.bf_mini_lobby(text,jsonb) to authenticated;

do $patch$
declare definition text;anchor text;matches integer;
begin
 definition:=pg_get_functiondef('public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)'::regprocedure);
 anchor:='public.bf_coin_shield_consume(s.user_id,';
 matches:=(length(definition)-length(replace(definition,anchor,'')))/length(anchor);
 if matches<>2 then raise exception 'Expected two Coin Shield consumption paths, found %',matches;end if;
 execute replace(definition,anchor,'s.coin_shield_opt_in AND '||anchor);
end $patch$;
notify pgrst,'reload schema';
commit;
