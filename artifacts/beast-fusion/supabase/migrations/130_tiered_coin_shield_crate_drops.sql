begin;

-- Keep each crate-opening bonus idempotent while letting its crate tier set
-- the chance. Care Den explorations and raid awards continue using the existing
-- five-percent bf_coin_shield_roll().
create or replace function public.bf_coin_shield_roll_with_chance(
 p_user uuid,p_source text,p_event_key text,p_chance_percent integer,p_details jsonb default '{}'::jsonb
) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare prior_delta integer; won boolean;
begin
 if p_user is null or p_source is null or p_event_key is null or btrim(p_event_key)=''
   or p_chance_percent is null or p_chance_percent not between 0 and 100 then
  raise exception 'Invalid Coin Shield roll';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('coin-shield-roll:'||p_user::text||':'||p_event_key,0));
 select delta into prior_delta from public.bf_coin_shield_ledger
  where user_id=p_user and event_key=p_event_key;
 if found then return prior_delta>0;end if;
 won:=public.bf_random_int(100)<p_chance_percent;
 perform public.bf_coin_shield_record(p_user,p_event_key,p_source,
  case when won then 1 else 0 end,
  coalesce(p_details,'{}'::jsonb)||jsonb_build_object('chance_percent',p_chance_percent));
 return won;
end $$;
revoke all on function public.bf_coin_shield_roll_with_chance(uuid,text,text,integer,jsonb)
 from public,anon,authenticated;

create or replace function public.bf_crate_coin_shield_drop()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare chance integer;
begin
 chance:=case
  when new.crate_key='enchanted' then 3
  when new.crate_key in('mythic','mythic_plus') then 5
  else 2
 end;
 new.coin_shield_awarded:=public.bf_coin_shield_roll_with_chance(
  new.user_id,'crate_opening','crate:'||new.id::text,chance,
  jsonb_build_object('crate_key',new.crate_key)
 );
 return new;
end $$;

notify pgrst,'reload schema';
commit;
